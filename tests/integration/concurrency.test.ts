import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { retryPendingEnquiry } from "@/services/lead-distribution";
import { processPaymentEvent } from "@/services/payment-webhook";
import { requestSubscription, setProviderActive } from "@/services/subscription";
import { currentQuota, enquiry, expectIntegrity, resetDatabase, submit } from "../helpers/db";

beforeEach(resetDatabase);

const count = (results: { allocationStatus: string }[], status: string) =>
  results.filter((r) => r.allocationStatus === status).length;

async function expectNoOveruse() {
  expect(await db().providerQuotaPeriod.count({ where: { usedQuota: { gt: 10 } } })).toBe(0);
  await expectIntegrity();
}

describe("simultaneous enquiries", () => {
  it("allocates 10 unique enquiries evenly", async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => submit(1)));
    expect(count(results, "ALLOCATED")).toBe(10);
    const used = await Promise.all(
      [1, 2, 3, 4].map(async (id) => (await currentQuota(id)).usedQuota),
    );
    expect(used).toEqual([10, 7, 7, 6]);
    await expectNoOveruse();
  });

  it("allocates 10 of 20 when the mandatory provider has 10 places", async () => {
    const results = await Promise.all(Array.from({ length: 20 }, () => submit(2)));
    expect([count(results, "ALLOCATED"), count(results, "PENDING")]).toEqual([10, 10]);
    expect(new Set(results.flatMap((r) => r.pendingReason ?? []))).toEqual(
      new Set(["Provider 5 has exhausted its monthly quota."]),
    );
    await expectNoOveruse();
  });

  it("handles 60 mixed-service enquiries without deadlock or overuse", async () => {
    const results = await Promise.all(Array.from({ length: 60 }, (_, i) => submit((i % 3) + 1)));
    expect(count(results, "ALLOCATED") + count(results, "PENDING")).toBe(60);
    expect(await db().leadAssignment.count()).toBe(count(results, "ALLOCATED") * 3);
    await expectNoOveruse();
  });

  it("accepts exactly one of 15 identical enquiries", async () => {
    const same = enquiry(1);
    const settled = await Promise.allSettled(Array.from({ length: 15 }, () => submit(1, same)));
    expect(settled.filter((s) => s.status === "fulfilled")).toHaveLength(1);
    for (const s of settled)
      if (s.status === "rejected") expect(s.reason).toMatchObject({ code: "DUPLICATE_ENQUIRY" });
    expect(await db().enquiry.count()).toBe(1);
    await expectNoOveruse();
  });
});

describe("allocation racing other operations", () => {
  it("stays consistent while payments reset quotas", async () => {
    const payments = await Promise.all([1, 4, 5].map((id) => requestSubscription(id)));
    const [results] = await Promise.all([
      Promise.all(Array.from({ length: 40 }, (_, i) => submit((i % 3) + 1))),
      ...payments.map((p, i) =>
        processPaymentEvent({
          eventId: `evt_race_${i}`,
          eventType: "payment.success",
          paymentId: p.externalPaymentId,
          amount: p.amount,
          currency: p.currency,
        }),
      ),
    ]);
    expect(results).toHaveLength(40);
    expect(await db().providerQuotaPeriod.count({ where: { providerId: { in: [1, 4, 5] } } })).toBe(
      6,
    );
    await expectNoOveruse();
  });

  it("stays consistent while providers are switched on and off", async () => {
    await Promise.all([
      ...Array.from({ length: 20 }, (_, i) => submit((i % 3) + 1)),
      ...Array.from({ length: 10 }, (_, i) => setProviderActive((i % 8) + 1, i % 2 === 0)),
    ]);
    await expectNoOveruse();
  });

  it("rolls an ended month over once and keeps history", async () => {
    await submit(1);
    await db()
      .$executeRaw`UPDATE provider_quota_period SET period_start = now() - interval '2 months', period_end = now() - interval '1 day'`;
    const results = await Promise.all(Array.from({ length: 20 }, () => submit(1)));
    expect([count(results, "ALLOCATED"), count(results, "PENDING")]).toEqual([10, 10]);
    expect(await db().providerQuotaPeriod.count({ where: { providerId: 1 } })).toBe(2);
    expect(await db().leadAssignment.count({ where: { providerId: 1 } })).toBe(11);
    await expectNoOveruse();
  });

  it("allocates once when the same pending lead is retried 10 times at once", async () => {
    await setProviderActive(1, false);
    const { enquiryId } = await submit(1);
    await setProviderActive(1, true);
    const results = await Promise.all(
      Array.from({ length: 10 }, () => retryPendingEnquiry(enquiryId)),
    );
    expect(count(results, "ALLOCATED")).toBe(10);
    expect(await db().leadAssignment.count()).toBe(3);
    expect((await currentQuota(1)).usedQuota).toBe(1);
    await expectNoOveruse();
  });
});
