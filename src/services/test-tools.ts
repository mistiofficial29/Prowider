import "server-only";
import { randomInt, randomUUID } from "node:crypto";
import { AppError } from "@/lib/errors";
import { db } from "@/lib/db";
import { SESSION_COOKIE, signWebhook, WEBHOOK_TOLERANCE_SECONDS } from "@/lib/security";
import type {
  ApiResponse,
  EnquiryResult,
  ProviderSummary,
  ToolResult,
  ToolState,
} from "@/types/api";
import { getProviders } from "./dashboard";
import { runIntegrityChecks } from "./integrity";
import { retryAllPending, submitEnquiry } from "./lead-distribution";
import { dispatchNotifications } from "./notification";
import type { PendingPayment } from "./subscription";

/*
 * Evaluation helpers. Leads, subscriptions and webhooks go through the public
 * HTTP endpoints, using the evaluator session for the protected subscription route. Every pass or
 * fail below is computed from real responses and from the database.
 */

type Check = ToolResult["checks"][number];
type ToolResponse = ToolResult["responses"][number];
interface Call<T> extends ToolResponse {
  start: number;
  end: number;
  body: ApiResponse<T> | null;
}

/* ---------- Shared helpers ---------- */

/** Where this deployment can reach itself. */
export function ownBaseUrl(): string {
  // Never forward a signed session or signed webhook to a request-supplied Host.
  const configured = process.env.APP_URL;
  const isLocal = /\/\/(localhost|127\.0\.0\.1)/.test(configured ?? "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL;
  const base =
    configured && !(process.env.VERCEL && isLocal)
      ? configured
      : vercel
        ? `https://${vercel}`
        : null;
  if (!base)
    throw new AppError(
      503,
      "SERVICE_UNAVAILABLE",
      "Set APP_URL to the address of this deployment.",
    );
  const url = new URL(base);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    (url.protocol !== "https:" && !(local && url.protocol === "http:"))
  ) {
    throw new AppError(
      503,
      "SERVICE_UNAVAILABLE",
      "APP_URL must be an HTTPS origin or local HTTP origin.",
    );
  }
  return url.origin;
}

async function post<T>(
  label: string,
  url: string,
  body: string,
  headers: Record<string, string> = {},
): Promise<Call<T>> {
  const start = performance.now();
  const done = (status: number, summary: string, parsed: ApiResponse<T> | null): Call<T> => {
    const end = performance.now();
    return { label, status, summary, body: parsed, start, end, ms: Math.round(end - start) };
  };
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(50_000),
      redirect: "error",
    });
    const parsed = (await response.json().catch(() => null)) as ApiResponse<T> | null;
    return done(response.status, parsed?.message ?? "Response was not JSON", parsed);
  } catch (error) {
    return done(
      0,
      error instanceof Error ? `Request failed: ${error.name}` : "Request failed",
      null,
    );
  }
}

/** Starts every request before awaiting any of them. */
async function allAtOnce<T>(calls: (() => Promise<Call<T>>)[]): Promise<Call<T>[]> {
  const settled = await Promise.allSettled(calls.map((call) => call()));
  return settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : []));
}

/** Highest number of requests that were in flight at the same moment. */
export function peakOverlap(calls: { start: number; end: number }[]): number {
  return Math.max(
    0,
    ...calls.map((c) => calls.filter((o) => o.start <= c.start && o.end > c.start).length),
  );
}

const check = (name: string, passed: boolean, detail: string): Check => ({ name, passed, detail });

const overlapCheck = (calls: Call<unknown>[]) => {
  const peak = peakOverlap(calls);
  return check(
    "Requests really overlapped",
    peak === calls.length,
    `${peak} of ${calls.length} were in flight together`,
  );
};

async function integrityCheck(): Promise<Check> {
  const checks = await runIntegrityChecks();
  const failed = checks.filter((c) => !c.passed);
  return check(
    "Database integrity",
    failed.length === 0,
    failed.length === 0
      ? `All ${checks.length} checks passed`
      : failed.map((c) => `${c.name}: ${c.violations}`).join("; "),
  );
}

interface Report {
  summary: ToolResult["summary"];
  checks: Check[];
  responses?: ToolResponse[];
}

async function runTool(title: string, work: () => Promise<Report>): Promise<ToolResult> {
  const startedAt = new Date().toISOString();
  const before = await getProviders();
  const start = performance.now();
  const { summary, checks, responses = [] } = await work();
  const durationMs = Math.round(performance.now() - start);
  const after = await getProviders();
  return {
    title,
    startedAt,
    durationMs,
    summary,
    checks,
    passed: checks.every((c) => c.passed),
    responses: responses.map(({ label, status, ms, summary: text }) => ({
      label,
      status,
      ms,
      summary: text,
    })),
    quotaChanges: quotaChanges(before, after),
  };
}

function quotaChanges(
  before: ProviderSummary[],
  after: ProviderSummary[],
): ToolResult["quotaChanges"] {
  const show = (p: ProviderSummary) => `${p.usedQuota}/${p.quotaLimit} used`;
  return after.flatMap((now) => {
    const was = before.find((p) => p.id === now.id);
    return was && show(was) !== show(now)
      ? [{ provider: now.name, before: show(was), after: show(now) }]
      : [];
  });
}

/* ---------- Synthetic enquiries ---------- */

const pick = <T>(items: readonly T[]) => items[randomInt(items.length)];
const FIRST = [
  "Aarav",
  "Diya",
  "Ishaan",
  "Kavya",
  "Rohan",
  "Meera",
  "Arjun",
  "Ananya",
  "Vihaan",
  "Sara",
];
const LAST = ["Sample", "Demo", "Tester", "Example", "Mock"];
const CITIES = ["Mumbai", "Pune", "Delhi", "Bengaluru", "Hyderabad", "Chennai", "Jaipur", "Kochi"];
const NEEDS = [
  "Need a quote for a two-bedroom apartment",
  "Looking for a site visit this weekend",
  "Require help with an urgent repair",
  "Want to compare prices before booking",
  "Need the work finished by month end",
];

export function syntheticEnquiry(
  serviceId: number,
  mobileNumber = `6${String(randomInt(1_000_000_000)).padStart(9, "0")}`,
) {
  return {
    customerName: `${pick(FIRST)} ${pick(LAST)}`,
    mobileNumber,
    city: pick(CITIES),
    serviceId,
    description: `[Test data] ${pick(NEEDS)}.`,
  };
}

const postEnquiry = (baseUrl: string, body: ReturnType<typeof syntheticEnquiry>) => () =>
  post<EnquiryResult>(
    `Service ${body.serviceId}`,
    `${baseUrl}/api/enquiries`,
    JSON.stringify(body),
  );

const savedEnquiries = (mobiles: string[]) =>
  db().enquiry.findMany({
    where: { mobileNumber: { in: mobiles.map((m) => `+91${m}`) } },
    select: { allocationStatus: true, assignments: { select: { providerId: true } } },
  });

const countStatus = (calls: Call<EnquiryResult>[], status: string) =>
  calls.filter((c) => c.body?.data?.allocationStatus === status).length;

/* ---------- Lead tools ---------- */

export function generateLeads(baseUrl: string, count: number, service: number | "mixed") {
  const title = count === 1 ? "Generate one test lead" : `Generate ${count} leads simultaneously`;
  return runTool(title, async () => {
    const mobiles = new Set<string>();
    while (mobiles.size < count) mobiles.add(syntheticEnquiry(1).mobileNumber);
    const bodies = [...mobiles].map((mobile, i) =>
      syntheticEnquiry(service === "mixed" ? (i % 3) + 1 : service, mobile),
    );

    const calls = await allAtOnce(bodies.map((body) => postEnquiry(baseUrl, body)));
    const created = calls.filter((c) => c.status === 201);
    const allocated = countStatus(calls, "ALLOCATED");
    const pending = countStatus(calls, "PENDING");
    const saved = await savedEnquiries([...mobiles]);
    const savedAllocated = saved.filter((e) => e.allocationStatus === "ALLOCATED");
    const complete = savedAllocated.filter(
      (e) => new Set(e.assignments.map((a) => a.providerId)).size === 3,
    );

    return {
      summary: [
        { label: "Total requests", value: calls.length },
        { label: "Successful", value: created.length },
        { label: "Allocated", value: allocated },
        { label: "Pending", value: pending },
        { label: "Duplicates rejected", value: calls.filter((c) => c.status === 409).length },
        {
          label: "Failed",
          value: calls.filter((c) => c.status !== 201 && c.status !== 409).length,
        },
      ],
      checks: [
        check(
          "Every request was accepted",
          created.length === count,
          `${created.length} of ${count} returned HTTP 201`,
        ),
        ...(count > 1 ? [overlapCheck(calls)] : []),
        check(
          "Database matches the responses",
          saved.length === created.length && savedAllocated.length === allocated,
          `${saved.length} saved, ${savedAllocated.length} allocated, ${saved.length - savedAllocated.length} pending`,
        ),
        check(
          "No partial allocations",
          complete.length === savedAllocated.length,
          `${complete.length} of ${savedAllocated.length} allocated leads have three different providers`,
        ),
        await integrityCheck(),
      ],
      responses: calls,
    };
  });
}

export function submitDuplicates(baseUrl: string, serviceId: number) {
  return runTool("Submit the same enquiry five times at once", async () => {
    const body = syntheticEnquiry(serviceId);
    const calls = await allAtOnce(Array.from({ length: 5 }, () => postEnquiry(baseUrl, body)));
    const accepted = calls.filter((c) => c.status === 201).length;
    const rejected = calls.filter((c) => c.status === 409).length;
    const saved = await savedEnquiries([body.mobileNumber]);
    return {
      summary: [
        { label: "Total requests", value: calls.length },
        { label: "Accepted", value: accepted },
        { label: "Duplicates rejected", value: rejected },
        { label: "Failed", value: calls.length - accepted - rejected },
      ],
      checks: [
        overlapCheck(calls),
        check("Exactly one was accepted", accepted === 1, `${accepted} returned HTTP 201`),
        check("The other four were rejected", rejected === 4, `${rejected} returned HTTP 409`),
        check("One row in the database", saved.length === 1, `${saved.length} saved`),
        await integrityCheck(),
      ],
      responses: calls,
    };
  });
}

export function sameMobileDifferentServices(baseUrl: string) {
  return runTool("Same mobile number, three services", async () => {
    const first = syntheticEnquiry(1);
    const calls = await allAtOnce(
      [1, 2, 3].map((serviceId) => postEnquiry(baseUrl, { ...first, serviceId })),
    );
    const accepted = calls.filter((c) => c.status === 201).length;
    const saved = await savedEnquiries([first.mobileNumber]);
    return {
      summary: [
        { label: "Total requests", value: calls.length },
        { label: "Accepted", value: accepted },
        { label: "Allocated", value: countStatus(calls, "ALLOCATED") },
        { label: "Pending", value: countStatus(calls, "PENDING") },
      ],
      checks: [
        check("All three were accepted", accepted === 3, `${accepted} returned HTTP 201`),
        check("Three rows in the database", saved.length === 3, `${saved.length} saved`),
        await integrityCheck(),
      ],
      responses: calls,
    };
  });
}

export function retryPending() {
  return runTool("Retry pending allocations", async () => {
    const results = await retryAllPending();
    const allocated = results.filter((r) => r.allocationStatus === "ALLOCATED").length;
    const reasons = new Set(results.flatMap((r) => (r.pendingReason ? [r.pendingReason] : [])));
    return {
      summary: [
        { label: "Retried", value: results.length },
        { label: "Now allocated", value: allocated },
        { label: "Still pending", value: results.length - allocated },
        ...[...reasons].map((reason) => ({ label: "Reason", value: reason })),
      ],
      checks: [await integrityCheck()],
    };
  });
}

/* ---------- Payment tools ---------- */

interface WebhookResult {
  duplicate: boolean;
}

const newEventId = () => `evt_${randomUUID().replaceAll("-", "")}`;

function webhookBody(payment: PendingPayment, eventType: string, eventId = newEventId()) {
  return JSON.stringify({
    eventId,
    eventType,
    paymentId: payment.externalPaymentId,
    amount: payment.amount,
    currency: payment.currency,
  });
}

/** Signs on the server and calls the real endpoint, like a payment gateway would. */
function deliverWebhook(
  baseUrl: string,
  label: string,
  body: string,
  headers?: Record<string, string>,
) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  return post<WebhookResult>(
    label,
    `${baseUrl}/api/webhook/payment-success`,
    body,
    headers ?? {
      "x-webhook-timestamp": timestamp,
      "x-webhook-signature": signWebhook(body, timestamp),
    },
  );
}

async function subscribe(baseUrl: string, providerId: number, session: string) {
  const call = await post<PendingPayment>(
    "Subscribe",
    `${baseUrl}/api/subscribe`,
    JSON.stringify({ providerId }),
    { cookie: `${SESSION_COOKIE}=${session}`, origin: new URL(baseUrl).origin },
  );
  if (!call.body?.data) throw new Error(`Subscribe returned HTTP ${call.status}`);
  return { call, payment: call.body.data };
}

async function paymentState(payment: PendingPayment) {
  const [record, periods, active] = await Promise.all([
    db().payment.findUniqueOrThrow({
      where: { externalPaymentId: payment.externalPaymentId },
      include: { subscription: true, _count: { select: { events: true } } },
    }),
    db().providerQuotaPeriod.findMany({
      where: { providerId: payment.providerId },
      orderBy: { createdAt: "asc" },
    }),
    db().subscription.findFirst({
      where: { providerId: payment.providerId, status: "ACTIVE" },
      select: { id: true },
    }),
  ]);
  const current = periods.find((p) => p.isCurrent);
  return {
    payment: record.status,
    subscription: record.subscription.status,
    events: record._count.events,
    periods: periods.length,
    currentPeriodId: current?.id,
    used: current?.usedQuota,
    limit: current?.quotaLimit,
    activeSubscriptionId: active?.id,
  };
}

type PaymentState = Awaited<ReturnType<typeof paymentState>>;

const stillPending = (s: PaymentState) =>
  check(
    "Subscribing alone activated nothing",
    s.payment === "PENDING" && s.subscription === "PENDING",
    `Before the webhook: payment ${s.payment}, subscription ${s.subscription}`,
  );
const activatedOnce = (before: PaymentState, after: PaymentState) => [
  check(
    "Subscription is active",
    after.payment === "SUCCESS" && after.subscription === "ACTIVE",
    `Payment ${after.payment}, subscription ${after.subscription}`,
  ),
  check(
    "Quota was reset exactly once",
    after.periods === before.periods + 1,
    `${after.periods - before.periods} new quota period(s), ${after.used}/${after.limit} used`,
  ),
];
const unchanged = (before: PaymentState, after: PaymentState) =>
  check(
    "Quota and existing subscription unchanged",
    after.currentPeriodId === before.currentPeriodId &&
      after.periods === before.periods &&
      after.activeSubscriptionId === before.activeSubscriptionId,
    `${after.periods - before.periods} new quota period(s)`,
  );

const outcomeSummary = (before: PaymentState, after: PaymentState) => [
  { label: "Payment", value: after.payment },
  { label: "Subscription", value: after.subscription },
  { label: "Events recorded", value: after.events - before.events },
];

export type PaymentScenario =
  "success" | "failed" | "duplicate" | "concurrent-duplicate" | "invalid-signature";

const PAYMENT_TITLES: Record<PaymentScenario, string> = {
  success: "Successful payment",
  failed: "Failed payment",
  duplicate: "Duplicate webhook events",
  "concurrent-duplicate": "Ten identical webhooks at once",
  "invalid-signature": "Invalid webhook signatures",
};

export async function simulatePayment(
  baseUrl: string,
  providerId: number,
  scenario: PaymentScenario,
  session: string,
) {
  return runTool(`${PAYMENT_TITLES[scenario]}: Provider ${providerId}`, async () => {
    const { call, payment } = await subscribe(baseUrl, providerId, session);
    const before = await paymentState(payment);
    const responses: Call<unknown>[] = [call];
    const checks: Check[] = [stillPending(before)];

    if (scenario === "success") {
      responses.push(
        await deliverWebhook(baseUrl, "payment.success", webhookBody(payment, "payment.success")),
      );
      const after = await paymentState(payment);
      checks.push(...activatedOnce(before, after), await integrityCheck());
      return { summary: outcomeSummary(before, after), checks, responses };
    }

    if (scenario === "failed") {
      responses.push(
        await deliverWebhook(baseUrl, "payment.failed", webhookBody(payment, "payment.failed")),
      );
      const after = await paymentState(payment);
      checks.push(
        check(
          "Failure recorded",
          after.payment === "FAILED" && after.subscription === "FAILED",
          `Payment ${after.payment}, subscription ${after.subscription}`,
        ),
        unchanged(before, after),
        await integrityCheck(),
      );
      return { summary: outcomeSummary(before, after), checks, responses };
    }

    if (scenario === "duplicate") {
      const body = webhookBody(payment, "payment.success");
      const first = await deliverWebhook(baseUrl, "First delivery", body);
      const repeat = await deliverWebhook(baseUrl, "Same event again", body);
      const other = await deliverWebhook(
        baseUrl,
        "New event id, same payment",
        webhookBody(payment, "payment.success"),
      );
      responses.push(first, repeat, other);
      const after = await paymentState(payment);
      checks.push(
        check("First delivery was processed", first.body?.data?.duplicate === false, first.summary),
        check(
          "Same event was ignored",
          repeat.status === 200 && repeat.body?.data?.duplicate === true,
          repeat.summary,
        ),
        check(
          "Second event for the payment was ignored",
          other.status === 200 && other.body?.data?.duplicate === true,
          other.summary,
        ),
        ...activatedOnce(before, after),
        await integrityCheck(),
      );
      return { summary: outcomeSummary(before, after), checks, responses };
    }

    if (scenario === "concurrent-duplicate") {
      const body = webhookBody(payment, "payment.success");
      const calls = await allAtOnce(
        Array.from(
          { length: 10 },
          (_, i) => () => deliverWebhook(baseUrl, `Delivery ${i + 1}`, body),
        ),
      );
      responses.push(...calls);
      const after = await paymentState(payment);
      const processed = calls.filter((c) => c.body?.data?.duplicate === false).length;
      const ignored = calls.filter((c) => c.body?.data?.duplicate === true).length;
      checks.push(
        overlapCheck(calls),
        check(
          "Exactly one was processed",
          processed === 1 && ignored === 9,
          `${processed} processed, ${ignored} ignored`,
        ),
        ...activatedOnce(before, after),
        await integrityCheck(),
      );
      return { summary: outcomeSummary(before, after), checks, responses };
    }

    const body = webhookBody(payment, "payment.success");
    const now = Math.floor(Date.now() / 1000);
    const headers = (signature: string, timestamp = String(now)) => ({
      "x-webhook-timestamp": timestamp,
      "x-webhook-signature": signature,
    });
    const expired = String(now - WEBHOOK_TOLERANCE_SECONDS - 60);
    const attempts = [
      await deliverWebhook(
        baseUrl,
        "Signed with the wrong secret",
        body,
        headers(signWebhook(body, String(now), "not-the-real-secret")),
      ),
      await deliverWebhook(baseUrl, "No signature", body, {}),
      await deliverWebhook(
        baseUrl,
        "Body changed after signing",
        body.replace("payment.success", "payment.failed"),
        headers(signWebhook(body, String(now))),
      ),
      await deliverWebhook(
        baseUrl,
        "Expired timestamp",
        body,
        headers(signWebhook(body, expired), expired),
      ),
    ];
    responses.push(...attempts);
    const after = await paymentState(payment);
    checks.push(
      check(
        "All four were rejected",
        attempts.every((a) => a.status === 403),
        attempts.map((a) => `HTTP ${a.status}`).join(", "),
      ),
      check(
        "Payment is still pending",
        after.payment === "PENDING" && after.events === before.events,
        `Payment ${after.payment}, ${after.events - before.events} events recorded`,
      ),
      unchanged(before, after),
    );
    return { summary: outcomeSummary(before, after), checks, responses };
  });
}

/** A signed successful payment for every provider: the honest way to refill quotas. */
export function renewAllProviders(baseUrl: string, session: string) {
  return runTool("Successful payment for all providers", async () => {
    const providers = await db().provider.findMany({
      select: { id: true },
      orderBy: { id: "asc" },
    });
    const responses = await allAtOnce(
      providers.map(({ id }) => async () => {
        const { payment } = await subscribe(baseUrl, id, session);
        return deliverWebhook(
          baseUrl,
          payment.providerName,
          webhookBody(payment, "payment.success"),
        );
      }),
    );
    const activated = responses.filter((r) => r.body?.data?.duplicate === false).length;
    const after = await getProviders();
    const active = after.filter((p) => p.subscriptionStatus === "ACTIVE" && p.isActive).length;
    return {
      summary: [
        { label: "Webhooks sent", value: responses.length },
        { label: "Activated", value: activated },
      ],
      checks: [
        check(
          "Every payment was processed",
          activated === providers.length,
          `${activated} of ${providers.length}`,
        ),
        check(
          "Every provider is active and subscribed",
          active === providers.length,
          `${active} of ${providers.length}`,
        ),
        await integrityCheck(),
      ],
      responses,
    };
  });
}

/* ---------- Notification tools ---------- */

export function simulateNotificationFailure(serviceId: number) {
  return runTool("Simulate a notification failure", async () => {
    // The public API has no way to request a failure, so this one tool calls the
    // same service function directly and marks the notifications to fail once.
    const lead = await submitEnquiry(
      { ...syntheticEnquiry(serviceId), mobileNumber: `+91${syntheticEnquiry(1).mobileNumber}` },
      { simulatedFailures: 1 },
    );
    if (lead.allocationStatus === "PENDING") {
      return {
        summary: [{ label: "Lead", value: "PENDING" }],
        checks: [
          check(
            "A lead was allocated to notify about",
            false,
            `${lead.pendingReason} Run a successful payment for that provider first.`,
          ),
        ],
      };
    }
    await dispatchNotifications({ enquiryId: lead.enquiryId });
    const assignments = await db().leadAssignment.findMany({
      where: { enquiryId: lead.enquiryId },
      include: { notifications: true },
    });
    const failed = assignments.flatMap((a) => a.notifications).filter((n) => n.status === "FAILED");
    return {
      summary: [
        { label: "Lead", value: lead.allocationStatus },
        { label: "Assignments kept", value: assignments.length },
        { label: "Failed notifications", value: failed.length },
      ],
      checks: [
        check(
          "The lead kept its three providers",
          assignments.length === 3,
          lead.providers.map((p) => p.name).join(", "),
        ),
        check(
          "All three failures were recorded",
          failed.length === 3 && failed.every((n) => n.lastError),
          failed[0]?.lastError ?? "No error stored",
        ),
        check(
          "A retry time was set",
          failed.length > 0 && failed.every((n) => n.nextRetryAt),
          "Retried automatically when due, or manually now",
        ),
        await integrityCheck(),
      ],
    };
  });
}

export function retryNotifications() {
  return runTool("Retry failed notifications", async () => {
    const totals = async () => {
      const [assignments, quota] = await Promise.all([
        db().leadAssignment.count(),
        db().providerQuotaPeriod.aggregate({ _sum: { usedQuota: true } }),
      ]);
      return { assignments, quota: quota._sum.usedQuota ?? 0 };
    };
    const before = await totals();
    const result = await dispatchNotifications({ includeAllFailed: true, limit: 100 });
    const after = await totals();
    return {
      summary: [
        { label: "Retried", value: result.claimed },
        { label: "Sent (simulated)", value: result.sent },
        { label: "Failed", value: result.failed },
      ],
      checks: [
        check(
          "Every retry was delivered",
          result.failed === 0,
          `${result.sent} of ${result.claimed} sent`,
        ),
        check(
          "No assignments were added",
          after.assignments === before.assignments,
          `${before.assignments} before, ${after.assignments} after`,
        ),
        check(
          "No quota was used",
          after.quota === before.quota,
          `${before.quota} before, ${after.quota} after`,
        ),
      ],
    };
  });
}

/* ---------- Panel state ---------- */

export function integrityReport() {
  return runTool("Database integrity checks", async () => {
    const results = await runIntegrityChecks();
    return {
      summary: [
        { label: "Checks", value: results.length },
        { label: "Passed", value: results.filter((r) => r.passed).length },
      ],
      checks: results.map((r) =>
        check(r.name, r.passed, r.passed ? "No violations" : `${r.violations} violation(s)`),
      ),
    };
  });
}

export async function getToolState(): Promise<ToolState> {
  const providerName = { select: { name: true } } as const;
  const [pending, pendingTotal, notifications, counts, events, auditRows] = await Promise.all([
    db().enquiry.findMany({
      where: { allocationStatus: "PENDING" },
      orderBy: { createdAt: "asc" },
      take: 20,
      include: { service: { select: { name: true } } },
    }),
    db().enquiry.count({ where: { allocationStatus: "PENDING" } }),
    db().notification.findMany({
      orderBy: { updatedAt: "desc" },
      take: 15,
      include: { leadAssignment: { select: { provider: providerName } } },
    }),
    db().notification.groupBy({ by: ["status"], _count: true }),
    db().paymentEvent.findMany({
      orderBy: { createdAt: "desc" },
      take: 15,
      include: { payment: { select: { provider: providerName } } },
    }),
    db().auditLog.findMany({ orderBy: { id: "desc" }, take: 20 }),
  ]);
  return {
    pending: pending.map((e) => ({
      id: e.id,
      serviceName: e.service.name,
      reason: e.pendingReason ?? "",
      createdAt: e.createdAt.toISOString(),
    })),
    pendingTotal,
    notifications: notifications.map((n) => ({
      id: n.id,
      providerName: n.leadAssignment.provider.name,
      status: n.status,
      attempts: n.attempts,
      lastError: n.lastError,
      nextRetryAt: n.nextRetryAt?.toISOString() ?? null,
      updatedAt: n.updatedAt.toISOString(),
    })),
    notificationCounts: {
      PENDING: 0,
      PROCESSING: 0,
      SENT: 0,
      FAILED: 0,
      ...Object.fromEntries(counts.map((c) => [c.status, c._count])),
    },
    paymentEvents: events.map((e) => ({
      id: e.id,
      providerName: e.payment.provider.name,
      eventType: e.eventType,
      status: e.processingStatus,
      outcome: e.outcome,
      createdAt: e.createdAt.toISOString(),
    })),
    audit: auditRows.map((a) => ({
      id: String(a.id),
      action: a.action,
      entity: [a.entityType, a.entityId?.slice(0, 8)].filter(Boolean).join(" "),
      createdAt: a.createdAt.toISOString(),
    })),
  };
}
