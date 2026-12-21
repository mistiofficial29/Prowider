import { randomInt } from "node:crypto";
import { NextRequest } from "next/server";
import { expect } from "vitest";
import { db } from "@/lib/db";
import { signWebhook } from "@/lib/security";
import type { EnquiryInput } from "@/lib/validation";
import { runIntegrityChecks } from "@/services/integrity";
import { submitEnquiry } from "@/services/lead-distribution";
import { seedDatabase } from "../../prisma/seed-data";
import { POST as webhookRoute } from "@/app/api/webhook/payment-success/route";

export async function resetDatabase() {
  await db()
    .$executeRaw`TRUNCATE service, provider, provider_service, allocation_rule, rotation_state, enquiry,
    provider_quota_period, lead_assignment, subscription, payment, payment_event, notification, audit_log, rate_limit
    RESTART IDENTITY CASCADE`;
  await seedDatabase(db());
}

let sequence = randomInt(100_000);
export function enquiry(serviceId: number, overrides: Partial<EnquiryInput> = {}): EnquiryInput {
  sequence++;
  return {
    customerName: "Test Customer",
    mobileNumber: `+916${String(sequence).padStart(9, "0")}`,
    city: "Testville",
    serviceId,
    description: "Synthetic enquiry for automated tests",
    ...overrides,
  };
}

export const submit = (serviceId: number, overrides?: Partial<EnquiryInput>) =>
  submitEnquiry(enquiry(serviceId, overrides));
export const ids = (result: { providers: { id: number }[] }) => result.providers.map((p) => p.id);

export const currentQuota = (providerId: number) =>
  db().providerQuotaPeriod.findFirstOrThrow({ where: { providerId, isCurrent: true } });
export const setUsed = (providerId: number, usedQuota: number) =>
  db().providerQuotaPeriod.updateMany({
    where: { providerId, isCurrent: true },
    data: { usedQuota },
  });

/** `skipUsage` is for tests that set used_quota by hand without real leads. */
export async function expectIntegrity({ skipUsage = false } = {}) {
  const failed = (await runIntegrityChecks()).filter(
    (c) => !c.passed && !(skipUsage && c.name.startsWith("Quota usage equals")),
  );
  expect(failed).toEqual([]);
}

export function sendWebhook(
  payload: unknown,
  options: { signature?: string | null; timestamp?: string | null; raw?: string } = {},
) {
  const body = options.raw ?? JSON.stringify(payload);
  const timestamp =
    options.timestamp === undefined ? String(Math.floor(Date.now() / 1000)) : options.timestamp;
  const signature =
    options.signature === undefined ? signWebhook(body, timestamp ?? "") : options.signature;
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (signature !== null) headers["x-webhook-signature"] = signature;
  if (timestamp !== null) headers["x-webhook-timestamp"] = timestamp;
  return webhookRoute(
    new NextRequest("http://localhost/api/webhook/payment-success", {
      method: "POST",
      headers,
      body,
    }),
  );
}
