import { beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { submitEnquiry } from "@/services/lead-distribution";
import { dispatchNotifications, type NotificationAdapter } from "@/services/notification";
import { currentQuota, enquiry, expectIntegrity, resetDatabase, submit } from "../helpers/db";

beforeEach(resetDatabase);

const statuses = async () => (await db().notification.findMany()).map((n) => n.status);

it("creates one pending notification per assignment, then sends it", async () => {
  await submit(1);
  expect(await statuses()).toEqual(["PENDING", "PENDING", "PENDING"]);
  expect(await dispatchNotifications()).toEqual({ claimed: 3, sent: 3, failed: 0 });
  expect(await statuses()).toEqual(["SENT", "SENT", "SENT"]);
  expect((await dispatchNotifications({ includeAllFailed: true })).claimed).toBe(0);
});

it("keeps the lead when delivery fails, records why, and recovers on retry", async () => {
  const { enquiryId } = await submitEnquiry(enquiry(1), { simulatedFailures: 1 });
  expect(await dispatchNotifications()).toMatchObject({ claimed: 3, failed: 3 });
  const [failed] = await db().notification.findMany();
  expect(failed).toMatchObject({
    status: "FAILED",
    attempts: 1,
    lastError: expect.stringContaining("Simulated email failure"),
  });
  expect(failed.nextRetryAt!.getTime()).toBeGreaterThan(Date.now());
  expect(await db().enquiry.findUniqueOrThrow({ where: { id: enquiryId } })).toMatchObject({
    allocationStatus: "ALLOCATED",
  });

  expect((await dispatchNotifications()).claimed).toBe(0); // backoff not over yet
  expect(await dispatchNotifications({ includeAllFailed: true })).toMatchObject({
    claimed: 3,
    sent: 3,
  });
  expect(await db().leadAssignment.count()).toBe(3);
  expect((await currentQuota(1)).usedQuota).toBe(1);
  await expectIntegrity();
});

it("retries automatically when due and stops after five attempts", async () => {
  await submitEnquiry(enquiry(1), { simulatedFailures: 99 });
  for (let attempt = 1; attempt <= 5; attempt++) {
    expect((await dispatchNotifications()).claimed).toBe(3);
    await db()
      .$executeRaw`UPDATE notification SET next_retry_at = now() - interval '1 second' WHERE next_retry_at IS NOT NULL`;
  }
  expect((await dispatchNotifications()).claimed).toBe(0);
  expect(await db().notification.findFirstOrThrow()).toMatchObject({
    status: "FAILED",
    attempts: 5,
    nextRetryAt: null,
  });
});

it("sends each notification once when 10 workers run together", async () => {
  await Promise.all([submit(1), submit(2), submit(3)]);
  const sent: string[] = [];
  const adapter: NotificationAdapter = {
    name: "recording",
    async send(n) {
      sent.push(n.notificationId);
      await new Promise((resolve) => setTimeout(resolve, 20));
    },
  };
  await Promise.all(
    Array.from({ length: 10 }, () => dispatchNotifications({ includeAllFailed: true }, adapter)),
  );
  expect(sent).toHaveLength(9);
  expect(new Set(sent).size).toBe(9);
});

it("recovers a notification whose worker died, and only after the timeout", async () => {
  await submit(1);
  await db().notification.updateMany({
    data: { status: "PROCESSING", attempts: 1, claimedAt: new Date() },
  });
  expect((await dispatchNotifications()).claimed).toBe(0);
  await db().notification.updateMany({ data: { claimedAt: new Date(Date.now() - 120_000) } });
  expect(await dispatchNotifications()).toMatchObject({ claimed: 3, sent: 3 });
});
