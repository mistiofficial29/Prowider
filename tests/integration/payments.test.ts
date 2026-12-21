import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import {
  requestSubscription,
  setProviderActive,
  type PendingPayment,
} from "@/services/subscription";
import { currentQuota, expectIntegrity, resetDatabase, sendWebhook, submit } from "../helpers/db";

beforeEach(resetDatabase);

const event = (p: PendingPayment, eventId: string, eventType = "payment.success", extra = {}) => ({
  eventId,
  eventType,
  paymentId: p.externalPaymentId,
  amount: p.amount,
  currency: p.currency,
  ...extra,
});
const payment = (p: PendingPayment) =>
  db().payment.findUniqueOrThrow({
    where: { externalPaymentId: p.externalPaymentId },
    include: { subscription: true },
  });
const periods = (providerId: number) => db().providerQuotaPeriod.count({ where: { providerId } });

describe("subscribe", () => {
  it("creates only pending records at the server's price", async () => {
    const p = await requestSubscription(1);
    expect(p).toMatchObject({ amount: 99900, currency: "INR", status: "PENDING", reused: false });
    expect(await payment(p)).toMatchObject({
      status: "PENDING",
      subscription: { status: "PENDING" },
    });
    expect(await periods(1)).toBe(1);
  });
  it("reuses an unpaid request, even when clicked twice at once", async () => {
    const all = await Promise.all(Array.from({ length: 5 }, () => requestSubscription(1)));
    expect(new Set(all.map((p) => p.externalPaymentId)).size).toBe(1);
  });
  it("rejects an unknown provider", async () => {
    await expect(requestSubscription(99)).rejects.toMatchObject({ status: 404 });
  });
});

describe("successful payment", () => {
  it("activates the subscription, resets quota to 10 and keeps lead history", async () => {
    for (let i = 0; i < 10; i++) await submit(1);
    expect((await submit(1)).allocationStatus).toBe("PENDING");
    await setProviderActive(1, false);
    const p = await requestSubscription(1);
    const response = await sendWebhook(event(p, "evt_1"));
    expect(response.status).toBe(200);
    expect(await payment(p)).toMatchObject({
      status: "SUCCESS",
      subscription: { status: "ACTIVE" },
    });
    expect(await currentQuota(1)).toMatchObject({ usedQuota: 0, quotaLimit: 10 });
    expect((await db().provider.findUniqueOrThrow({ where: { id: 1 } })).isActive).toBe(true);
    expect(await db().leadAssignment.count({ where: { providerId: 1 } })).toBe(10);
    await expectIntegrity();
  });

  it("does not reset again for the same event or a new event id", async () => {
    const p = await requestSubscription(1);
    await sendWebhook(event(p, "evt_1"));
    await submit(1);
    for (const id of ["evt_1", "evt_2"]) {
      const response = await sendWebhook(event(p, id));
      expect(response.status).toBe(200);
      expect((await response.json()).data).toEqual({ duplicate: true });
    }
    expect((await currentQuota(1)).usedQuota).toBe(1);
    expect(await periods(1)).toBe(2);
    expect(
      (await db().paymentEvent.findMany({ orderBy: { createdAt: "asc" } })).map((e) => [
        e.externalEventId,
        e.processingStatus,
      ]),
    ).toEqual([
      ["evt_1", "PROCESSED"],
      ["evt_2", "IGNORED"],
    ]);
  });

  it("processes 20 simultaneous deliveries once", async () => {
    const p = await requestSubscription(1);
    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, i) => sendWebhook(event(p, i < 10 ? "evt_same" : `evt_${i}`))),
    );
    expect(responses.every((r) => r.status === 200)).toBe(true);
    const bodies = await Promise.all(responses.map((r) => r.json()));
    expect(bodies.filter((b) => !b.data.duplicate)).toHaveLength(1);
    expect(await periods(1)).toBe(2);
    expect(await db().subscription.count({ where: { providerId: 1, status: "ACTIVE" } })).toBe(1);
  });
});

describe("failed payment", () => {
  it("records the failure and leaves a valid subscription and quota alone", async () => {
    const paid = await requestSubscription(1);
    await sendWebhook(event(paid, "evt_1"));
    await submit(1);
    const renewal = await requestSubscription(1);
    await sendWebhook(event(renewal, "evt_2", "payment.failed"));
    expect(await payment(renewal)).toMatchObject({
      status: "FAILED",
      subscription: { status: "FAILED" },
    });
    expect(await payment(paid)).toMatchObject({
      status: "SUCCESS",
      subscription: { status: "ACTIVE" },
    });
    expect((await currentQuota(1)).usedQuota).toBe(1);
    expect(await periods(1)).toBe(2);
  });
  it("does not activate an inactive provider", async () => {
    await setProviderActive(1, false);
    await sendWebhook(event(await requestSubscription(1), "evt_1", "payment.failed"));
    expect((await db().provider.findUniqueOrThrow({ where: { id: 1 } })).isActive).toBe(false);
  });
  it("cannot reverse a payment that already succeeded", async () => {
    const p = await requestSubscription(1);
    await sendWebhook(event(p, "evt_1"));
    expect((await sendWebhook(event(p, "evt_late", "payment.failed"))).status).toBe(200);
    expect(await payment(p)).toMatchObject({
      status: "SUCCESS",
      subscription: { status: "ACTIVE" },
    });
  });
});

describe("rejected webhooks change nothing", () => {
  const old = String(Math.floor(Date.now() / 1000) - 3600);
  it.each([
    ["missing signature", {}, { signature: null }, 403],
    ["invalid signature", {}, { signature: "0".repeat(64) }, 403],
    ["missing timestamp", {}, { timestamp: null }, 403],
    ["expired timestamp", {}, { timestamp: old }, 403],
    ["unknown payment", { paymentId: "pay_unknown" }, {}, 404],
    ["wrong amount", { amount: 1 }, {}, 400],
    ["wrong currency", { currency: "USD" }, {}, 400],
    ["unsupported event type", { eventType: "payment.refunded" }, {}, 400],
    ["malformed JSON", {}, { raw: "{oops" }, 400],
    ["oversized body", {}, { raw: "x".repeat(20_000) }, 400],
  ])("%s", async (_name, change, options, status) => {
    const p = await requestSubscription(1);
    const before = await currentQuota(1);
    const response = await sendWebhook(event(p, "evt_1", "payment.success", change), options);
    expect(response.status).toBe(status);
    expect((await response.json()).success).toBe(false);
    expect((await payment(p)).status).toBe("PENDING");
    expect(await currentQuota(1)).toEqual(before);
    expect(await db().paymentEvent.count()).toBe(0);
  });
});
