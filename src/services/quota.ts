import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { Tx } from "@/lib/db";
import { addMonthsUtc } from "@/lib/dates";

export interface LockedProvider {
  id: number;
  name: string;
  isActive: boolean;
  monthlyQuota: number;
}

export interface CurrentQuota {
  id: string;
  providerId: number;
  quotaLimit: number;
  usedQuota: number;
}

/**
 * Locks provider rows in ascending id order. Allocation, payments, rollover and
 * status changes all take these locks first and in this order, so they queue
 * behind each other instead of deadlocking.
 */
export function lockProviders(tx: Tx, providerIds: number[]) {
  return tx.$queryRaw<LockedProvider[]>`
    SELECT id, name, is_active AS "isActive", monthly_quota AS "monthlyQuota"
    FROM provider WHERE id IN (${Prisma.join(providerIds)})
    ORDER BY id FOR UPDATE`;
}

/** Moves an expired monthly window forward to the one that contains `now`. */
export function nextPeriod(previousEnd: Date, now: Date) {
  let months = 1;
  while (addMonthsUtc(previousEnd, months) <= now) months++;
  return {
    periodStart: addMonthsUtc(previousEnd, months - 1),
    periodEnd: addMonthsUtc(previousEnd, months),
  };
}

/**
 * Returns each provider's current quota period, locked. A period whose month has
 * ended is closed and replaced here, inside the caller's transaction, so there is
 * no scheduled job to miss. The provider rows must already be locked.
 */
export async function lockCurrentQuotas(
  tx: Tx,
  providers: LockedProvider[],
  now: Date,
): Promise<CurrentQuota[]> {
  const ids = providers.map((p) => p.id);
  const select = () => tx.$queryRaw<(CurrentQuota & { periodEnd: Date })[]>`
    SELECT id, provider_id AS "providerId", quota_limit AS "quotaLimit", used_quota AS "usedQuota", period_end AS "periodEnd"
    FROM provider_quota_period
    WHERE provider_id IN (${Prisma.join(ids)}) AND is_current
    ORDER BY provider_id FOR UPDATE`;

  const current = await select();
  const byProvider = new Map(current.map((q) => [q.providerId, q]));
  const stale = providers.filter((p) => {
    const quota = byProvider.get(p.id);
    return !quota || quota.periodEnd <= now;
  });
  if (stale.length === 0) return current;

  await tx.providerQuotaPeriod.updateMany({
    where: { providerId: { in: stale.map((p) => p.id) }, isCurrent: true },
    data: { isCurrent: false },
  });
  await tx.providerQuotaPeriod.createMany({
    data: stale.map((p) => ({
      providerId: p.id,
      quotaLimit: p.monthlyQuota,
      ...nextPeriod(byProvider.get(p.id)?.periodEnd ?? now, now),
    })),
  });
  return select();
}

/** A verified payment ends the current period early and starts a fresh month. */
export async function startPaidPeriod(tx: Tx, provider: LockedProvider, now: Date) {
  await tx.providerQuotaPeriod.updateMany({
    where: { providerId: provider.id, isCurrent: true },
    data: { isCurrent: false },
  });
  return tx.providerQuotaPeriod.create({
    data: {
      providerId: provider.id,
      periodStart: now,
      periodEnd: addMonthsUtc(now, 1),
      quotaLimit: provider.monthlyQuota,
    },
  });
}

/**
 * Atomically uses one lead from each period. The WHERE clause re-checks the
 * limit, so the caller can compare the count and roll back on any shortfall.
 */
export function consumeQuota(tx: Tx, periodIds: string[]): Promise<number> {
  return tx.$executeRaw`
    UPDATE provider_quota_period SET used_quota = used_quota + 1
    WHERE id IN (${Prisma.join(periodIds.map((id) => Prisma.sql`${id}::uuid`))})
      AND is_current AND used_quota < quota_limit`;
}
