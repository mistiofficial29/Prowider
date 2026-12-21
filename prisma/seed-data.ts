import type { PrismaClient } from "../src/generated/prisma/client";
import { addMonthsUtc } from "../src/lib/dates";

const SERVICES = [1, 2, 3];
const PROVIDERS = [1, 2, 3, 4, 5, 6, 7, 8];
const MONTHLY_QUOTA = 10;

/** Allocation rules from the assignment. Array order is the rotation order. */
export const RULES: Record<number, { mandatory: number[]; optional: number[] }> = {
  1: { mandatory: [1], optional: [2, 3, 4] },
  2: { mandatory: [5], optional: [6, 7, 8] },
  3: { mandatory: [1, 4], optional: [2, 3, 5, 6, 7, 8] },
};

/**
 * Safe to run any number of times. It only adds what is missing: existing
 * providers, quotas, rotation positions and leads are never changed.
 */
export async function seedDatabase(db: PrismaClient) {
  const now = new Date();
  await db.$transaction(
    async (tx) => {
      await tx.service.createMany({
        data: SERVICES.map((id) => ({ id, name: `Service ${id}` })),
        skipDuplicates: true,
      });
      await tx.provider.createMany({
        data: PROVIDERS.map((id) => ({ id, name: `Provider ${id}`, monthlyQuota: MONTHLY_QUOTA })),
        skipDuplicates: true,
      });
      const links = SERVICES.flatMap((serviceId) =>
        [...RULES[serviceId].mandatory, ...RULES[serviceId].optional].map((providerId) => ({
          serviceId,
          providerId,
        })),
      );
      await tx.providerService.createMany({ data: links, skipDuplicates: true });
      await tx.allocationRule.createMany({
        data: SERVICES.flatMap((serviceId) =>
          (["mandatory", "optional"] as const).flatMap((kind) =>
            RULES[serviceId][kind].map((providerId, rotationOrder) => ({
              serviceId,
              providerId,
              isMandatory: kind === "mandatory",
              rotationOrder,
            })),
          ),
        ),
        skipDuplicates: true,
      });
      await tx.rotationState.createMany({
        data: SERVICES.map((serviceId) => ({ serviceId })),
        skipDuplicates: true,
      });
      // The partial unique index makes this a no-op when a current period exists.
      await tx.providerQuotaPeriod.createMany({
        data: PROVIDERS.map((providerId) => ({
          providerId,
          periodStart: now,
          periodEnd: addMonthsUtc(now, 1),
          quotaLimit: MONTHLY_QUOTA,
        })),
        skipDuplicates: true,
      });
      // Rows were inserted with explicit ids, so move the sequences past them.
      await tx.$executeRaw`SELECT setval(pg_get_serial_sequence('service', 'id'), (SELECT max(id) FROM service))`;
      await tx.$executeRaw`SELECT setval(pg_get_serial_sequence('provider', 'id'), (SELECT max(id) FROM provider))`;
    },
    { timeout: 30_000 },
  );

  const [services, providers, mappings, rules] = await Promise.all([
    db.service.count(),
    db.provider.count(),
    db.providerService.count(),
    db.allocationRule.count(),
  ]);
  return { services, providers, mappings, rules };
}
