import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { retryAllPending, retryPendingEnquiry } from "@/services/lead-distribution";
import { setProviderActive } from "@/services/subscription";
import { seedDatabase } from "../../prisma/seed-data";
import {
  currentQuota,
  enquiry,
  expectIntegrity,
  ids,
  resetDatabase,
  setUsed,
  submit,
} from "../helpers/db";

beforeEach(resetDatabase);

describe("seed", () => {
  it("creates the required data and never resets it", async () => {
    await submit(1);
    const again = await seedDatabase(db());
    expect(again).toEqual({ services: 3, providers: 8, mappings: 16, rules: 16 });
    expect((await currentQuota(1)).usedQuota).toBe(1);
    expect(
      (await db().rotationState.findUniqueOrThrow({ where: { serviceId: 1 } })).nextIndex,
    ).toBe(2);
    expect(await db().providerQuotaPeriod.count()).toBe(8);
  });
});

describe("enquiries", () => {
  it("rejects a repeat for the same service but allows other services", async () => {
    const first = enquiry(1);
    await submit(1, first);
    await expect(submit(1, first)).rejects.toMatchObject({
      status: 409,
      code: "DUPLICATE_ENQUIRY",
    });
    await submit(2, { ...first, serviceId: 2 });
    await submit(3, { ...first, serviceId: 3 });
    expect(await db().enquiry.count({ where: { mobileNumber: first.mobileNumber } })).toBe(3);
  });
  it("rejects a service that is not in the database", async () => {
    await expect(submit(99)).rejects.toMatchObject({
      status: 400,
      fieldErrors: { serviceId: "Select a valid service" },
    });
    expect(await db().enquiry.count()).toBe(0);
  });
});

describe("distribution rules", () => {
  it("always includes the mandatory providers and three different ones", async () => {
    for (let i = 0; i < 3; i++) {
      const [one, two, three] = [ids(await submit(1)), ids(await submit(2)), ids(await submit(3))];
      expect(one).toContain(1);
      expect(two).toContain(5);
      expect(three).toEqual(expect.arrayContaining([1, 4]));
      for (const set of [one, two, three]) expect(new Set(set).size).toBe(3);
    }
    await expectIntegrity();
  });

  it("rotates fairly and shares optional leads evenly", async () => {
    const seen = [ids(await submit(1)), ids(await submit(1)), ids(await submit(1))];
    expect(seen).toEqual([
      [1, 2, 3],
      [1, 4, 2],
      [1, 3, 4],
    ]);
    for (let i = 0; i < 3; i++) await submit(1);
    const totals = await db().leadAssignment.groupBy({
      by: ["providerId"],
      _count: true,
      orderBy: { providerId: "asc" },
    });
    expect(totals.map((t) => [t.providerId, t._count])).toEqual([
      [1, 6],
      [2, 4],
      [3, 4],
      [4, 4],
    ]);
  });

  it("continues the rotation after every connection is dropped", async () => {
    expect(ids(await submit(1))).toEqual([1, 2, 3]);
    await db().$disconnect();
    delete (globalThis as { prowiderDb?: unknown }).prowiderDb;
    expect(ids(await submit(1))).toEqual([1, 4, 2]);
  });

  it("shares one quota across all of a provider's services", async () => {
    await submit(1);
    await submit(3);
    expect((await currentQuota(1)).usedQuota).toBe(2);
  });

  it("skips inactive and exhausted optional providers", async () => {
    await setProviderActive(2, false);
    expect(ids(await submit(1))).toEqual([1, 3, 4]);
    await setProviderActive(2, true);
    await setUsed(3, 10);
    expect(ids(await submit(1))).toEqual([1, 2, 4]);
  });
});

describe("pending leads", () => {
  it.each([
    [
      "inactive mandatory provider",
      () => setProviderActive(1, false),
      1,
      "Provider 1 is inactive.",
    ],
    [
      "exhausted mandatory provider",
      () => setUsed(5, 10),
      2,
      "Provider 5 has exhausted its monthly quota.",
    ],
    [
      "second mandatory provider of Service 3",
      () => setUsed(4, 10),
      3,
      "Provider 4 has exhausted its monthly quota.",
    ],
    [
      "too few optional providers",
      () => Promise.all([setProviderActive(2, false), setUsed(3, 10)]),
      1,
      "Insufficient eligible providers for Service 1.",
    ],
  ])(
    "%s: saved with a reason, no assignments, no quota used",
    async (_name, arrange, serviceId, reason) => {
      await arrange();
      const used = () => db().providerQuotaPeriod.aggregate({ _sum: { usedQuota: true } });
      const before = await used();
      const result = await submit(serviceId);
      expect(result).toMatchObject({
        allocationStatus: "PENDING",
        pendingReason: reason,
        providers: [],
      });
      expect(
        await db().enquiry.findUniqueOrThrow({ where: { id: result.enquiryId } }),
      ).toMatchObject({ allocationStatus: "PENDING", pendingReason: reason });
      expect(await db().leadAssignment.count()).toBe(0);
      expect(await used()).toEqual(before);
      expect((await db().rotationState.findUniqueOrThrow({ where: { serviceId } })).nextIndex).toBe(
        0,
      );
      await expectIntegrity({ skipUsage: true });
    },
  );

  it("allocates on retry once, however often it is retried", async () => {
    await setProviderActive(1, false);
    const { enquiryId } = await submit(1);
    expect((await retryPendingEnquiry(enquiryId)).allocationStatus).toBe("PENDING");
    await setProviderActive(1, true);
    expect(ids(await retryPendingEnquiry(enquiryId))).toEqual([1, 2, 3]);
    expect(ids(await retryPendingEnquiry(enquiryId))).toEqual([1, 2, 3]);
    expect(await db().leadAssignment.count()).toBe(3);
    expect((await currentQuota(1)).usedQuota).toBe(1);
    await expectIntegrity();
  });

  it("retries the oldest lead first", async () => {
    await setProviderActive(1, false);
    const first = await submit(1);
    const second = await submit(1);
    await setProviderActive(1, true);
    await setUsed(1, 9);
    expect((await retryAllPending()).map((r) => [r.enquiryId, r.allocationStatus])).toEqual([
      [first.enquiryId, "ALLOCATED"],
      [second.enquiryId, "PENDING"],
    ]);
  });
});

describe("rules the database enforces by itself", () => {
  it("blocks over-used and negative quotas", async () => {
    await expect(setUsed(1, 11)).rejects.toThrow();
    await expect(setUsed(1, -1)).rejects.toThrow();
  });
  it("blocks a second current quota period", async () => {
    const { providerId, periodStart, periodEnd } = await currentQuota(1);
    await expect(
      db().providerQuotaPeriod.create({
        data: { providerId, periodStart, periodEnd, quotaLimit: 10 },
      }),
    ).rejects.toThrow();
  });
  it("blocks partial allocations at commit", async () => {
    const { enquiryId } = await submit(1);
    await expect(
      db().$transaction(async (tx) => {
        const row = await tx.leadAssignment.findFirstOrThrow({ where: { enquiryId } });
        await tx.notification.deleteMany({ where: { leadAssignmentId: row.id } });
        await tx.leadAssignment.delete({ where: { id: row.id } });
      }),
    ).rejects.toThrow();
    expect(await db().leadAssignment.count({ where: { enquiryId } })).toBe(3);
  });
});

it("rolls back the enquiry, assignments, quota and rotation when writing the outbox fails", async () => {
  const before = await db().providerQuotaPeriod.aggregate({ _sum: { usedQuota: true } });
  await db().$executeRawUnsafe(
    "CREATE FUNCTION test_fail_notification() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'forced outbox failure'; END; $$",
  );
  try {
    await db().$executeRawUnsafe(
      "CREATE TRIGGER test_fail_notification BEFORE INSERT ON notification FOR EACH ROW EXECUTE FUNCTION test_fail_notification()",
    );
    await expect(submit(1)).rejects.toThrow();
    expect(await db().enquiry.count()).toBe(0);
    expect(await db().leadAssignment.count()).toBe(0);
    expect(await db().notification.count()).toBe(0);
    expect(await db().providerQuotaPeriod.aggregate({ _sum: { usedQuota: true } })).toEqual(before);
    expect(
      (await db().rotationState.findUniqueOrThrow({ where: { serviceId: 1 } })).nextIndex,
    ).toBe(0);
  } finally {
    await db().$executeRawUnsafe("DROP TRIGGER IF EXISTS test_fail_notification ON notification");
    await db().$executeRawUnsafe("DROP FUNCTION IF EXISTS test_fail_notification()");
  }
  expect((await submit(1)).allocationStatus).toBe("ALLOCATED");
  await expectIntegrity();
});
