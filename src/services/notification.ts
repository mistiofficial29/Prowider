import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { describeError, log } from "@/lib/log";
import { audit } from "./audit";

/* ---------- Delivery adapter ---------- */

export interface OutgoingNotification {
  notificationId: string;
  enquiryId: string;
  providerId: number;
  attempt: number;
  simulatedFailures: number;
}

export interface NotificationAdapter {
  readonly name: string;
  /** Resolves when delivered, throws when delivery failed. */
  send(notification: OutgoingNotification): Promise<void>;
}

/** SIMULATION: writes a log line. No real email is ever sent. */
export const simulatedEmailAdapter: NotificationAdapter = {
  name: "simulated-email",
  async send(n) {
    if (n.attempt <= n.simulatedFailures)
      throw new Error("Simulated email failure: provider mailbox unavailable");
    log("info", "simulated_email_sent", {
      notificationId: n.notificationId,
      enquiryId: n.enquiryId,
      providerId: n.providerId,
    });
  },
};

function configuredAdapter(): NotificationAdapter {
  switch (env().NOTIFICATION_MODE) {
    case "simulation":
      return simulatedEmailAdapter;
  }
}

/* ---------- Outbox processing ---------- */

export const MAX_AUTOMATIC_ATTEMPTS = 5;
const PROCESSING_TIMEOUT_SECONDS = 60;

/** 30s, 60s, 120s, 240s after attempts 1 to 4; none after the last attempt. */
export function nextRetryDelaySeconds(attempt: number): number | null {
  return attempt >= MAX_AUTOMATIC_ATTEMPTS ? null : 30 * 2 ** (attempt - 1);
}

export interface DispatchOptions {
  enquiryId?: string;
  limit?: number;
  /** Manual retry: also take failures that are waiting or out of attempts. */
  includeAllFailed?: boolean;
}

export interface DispatchResult {
  claimed: number;
  sent: number;
  failed: number;
}

interface Claimed extends Omit<OutgoingNotification, "attempt"> {
  attempts: number;
}

/**
 * Atomically claims deliverable rows. SKIP LOCKED plus the status change means
 * two workers can never claim the same row. A row stuck in PROCESSING because
 * its server died becomes claimable again after the timeout.
 */
function claim({ enquiryId, limit = 25, includeAllFailed = false }: DispatchOptions) {
  const failed = includeAllFailed
    ? Prisma.sql`n.status = 'FAILED'`
    : Prisma.sql`(n.status = 'FAILED' AND n.next_retry_at <= now())`;
  const scope = enquiryId ? Prisma.sql`AND a.enquiry_id = ${enquiryId}::uuid` : Prisma.empty;
  return db().$queryRaw<Claimed[]>`
    WITH due AS (
      SELECT n.id, a.enquiry_id, a.provider_id
      FROM notification n JOIN lead_assignment a ON a.id = n.lead_assignment_id
      WHERE (n.status = 'PENDING' OR ${failed}
        OR (n.status = 'PROCESSING' AND n.claimed_at < now() - make_interval(secs => ${PROCESSING_TIMEOUT_SECONDS}::int)))
        ${scope}
      ORDER BY n.created_at LIMIT ${limit}
      FOR UPDATE OF n SKIP LOCKED
    )
    UPDATE notification n
    SET status = 'PROCESSING', attempts = n.attempts + 1, claimed_at = now(), next_retry_at = NULL, updated_at = now()
    FROM due WHERE n.id = due.id
    RETURNING n.id AS "notificationId", due.enquiry_id AS "enquiryId", due.provider_id AS "providerId",
      n.attempts, n.simulated_failures AS "simulatedFailures"`;
}

/**
 * Delivers outstanding notifications. It only ever touches notification rows, so
 * it cannot create assignments or use quota. Delivery is at-least-once.
 */
export async function dispatchNotifications(
  options: DispatchOptions = {},
  adapter = configuredAdapter(),
): Promise<DispatchResult> {
  const claimed = await claim(options);
  const delivered = await Promise.all(claimed.map((row) => deliver(row, adapter)));
  const sent = delivered.filter(Boolean).length;
  return { claimed: claimed.length, sent, failed: claimed.length - sent };
}

async function deliver(
  { attempts: attempt, ...row }: Claimed,
  adapter: NotificationAdapter,
): Promise<boolean> {
  // Matching on `attempts` stops a slow worker overwriting a newer claim.
  const mine = { id: row.notificationId, status: "PROCESSING" as const, attempts: attempt };
  const entity = { entityType: "notification", entityId: row.notificationId };

  if (attempt > 1) await audit({ action: "NOTIFICATION_RETRIED", ...entity, details: { attempt } });
  try {
    await adapter.send({ ...row, attempt });
  } catch (error) {
    const message = (error instanceof Error ? error.message : "Delivery failed").slice(0, 300);
    const delay = nextRetryDelaySeconds(attempt);
    await db().notification.updateMany({
      where: mine,
      data: {
        status: "FAILED",
        lastError: message,
        nextRetryAt: delay === null ? null : new Date(Date.now() + delay * 1000),
      },
    });
    await audit({ action: "NOTIFICATION_FAILED", ...entity, details: { attempt, error: message } });
    return false;
  }
  await db().notification.updateMany({
    where: mine,
    data: { status: "SENT", sentAt: new Date(), lastError: null },
  });
  return true;
}

/**
 * Runs after the response has been sent. Besides the new lead it picks up older
 * rows that are due, so ordinary traffic also drives automatic retries.
 */
export async function dispatchAfterResponse(enquiryId?: string) {
  try {
    if (enquiryId) await dispatchNotifications({ enquiryId });
    await dispatchNotifications({ limit: enquiryId ? 10 : 150 });
  } catch (error) {
    // The outbox rows are still there and will be picked up by a later run.
    log("error", "notification_dispatch_failed", { enquiryId, ...describeError(error) });
  }
}
