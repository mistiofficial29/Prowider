import "server-only";
import { randomUUID } from "node:crypto";
import { db, inTransaction, type Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { EnquiryInput } from "@/lib/validation";
import { decideAllocation, PROVIDERS_PER_LEAD } from "./allocation-policy";
import { audit, auditInTx } from "./audit";
import { consumeQuota, lockCurrentQuotas, lockProviders } from "./quota";

export interface AllocationResult {
  enquiryId: string;
  allocationStatus: "ALLOCATED" | "PENDING";
  pendingReason: string | null;
  providers: { id: number; name: string }[];
}

interface AllocationOptions {
  /** Test tools only: how many simulated deliveries should fail per notification. */
  simulatedFailures?: number;
}

/**
 * Allocates one enquiry inside the caller's transaction, which must already hold
 * the enquiry row. Lock order: enquiry, rotation state, providers by id, quotas.
 * Either all three assignments are written or none are.
 */
async function allocate(
  tx: Tx,
  enquiryId: string,
  serviceId: number,
  options: AllocationOptions,
): Promise<AllocationResult> {
  const now = new Date();

  // Leads for the same service queue here, which is what makes rotation exact.
  const [rotation] = await tx.$queryRaw<{ nextIndex: number; serviceName: string }[]>`
    SELECT r.next_index AS "nextIndex", s.name AS "serviceName"
    FROM rotation_state r JOIN service s ON s.id = r.service_id
    WHERE r.service_id = ${serviceId} FOR UPDATE OF r`;
  if (!rotation) throw new Error(`No rotation state for service ${serviceId}; run the seed`);

  const rules = await tx.allocationRule.findMany({
    where: { serviceId },
    orderBy: { rotationOrder: "asc" },
  });
  if (rules.length === 0)
    throw new Error(`No allocation rules for service ${serviceId}; run the seed`);
  const providers = await lockProviders(
    tx,
    rules.map((r) => r.providerId),
  );
  const quotas = await lockCurrentQuotas(tx, providers, now);

  const providerById = new Map(providers.map((p) => [p.id, p]));
  const quotaByProvider = new Map(quotas.map((q) => [q.providerId, q]));
  const decision = decideAllocation(
    rotation.serviceName,
    rules.map((rule) => {
      const provider = providerById.get(rule.providerId)!;
      const quota = quotaByProvider.get(rule.providerId)!;
      return {
        providerId: provider.id,
        name: provider.name,
        isMandatory: rule.isMandatory,
        isActive: provider.isActive,
        remainingQuota: quota.quotaLimit - quota.usedQuota,
      };
    }),
    rotation.nextIndex,
  );

  if (!decision.allocated) {
    await tx.enquiry.update({ where: { id: enquiryId }, data: { pendingReason: decision.reason } });
    await auditInTx(tx, {
      action: "LEAD_PENDING",
      entityType: "enquiry",
      entityId: enquiryId,
      details: { serviceId, reason: decision.reason },
    });
    return {
      enquiryId,
      allocationStatus: "PENDING",
      pendingReason: decision.reason,
      providers: [],
    };
  }

  const { providerIds } = decision;
  const consumed = await consumeQuota(
    tx,
    providerIds.map((id) => quotaByProvider.get(id)!.id),
  );
  if (consumed !== PROVIDERS_PER_LEAD) {
    // Unreachable while the locks are held. Throwing rolls everything back.
    throw new Error(`Expected to use quota for ${PROVIDERS_PER_LEAD} providers, used ${consumed}`);
  }

  const assignments = providerIds.map((providerId) => ({
    id: randomUUID(),
    enquiryId,
    providerId,
    quotaPeriodId: quotaByProvider.get(providerId)!.id,
    assignedAt: now,
  }));
  await tx.leadAssignment.createMany({ data: assignments });
  await tx.notification.createMany({
    data: assignments.map((a) => ({
      leadAssignmentId: a.id,
      simulatedFailures: options.simulatedFailures ?? 0,
    })),
  });
  await tx.rotationState.update({ where: { serviceId }, data: { nextIndex: decision.nextIndex } });
  await tx.enquiry.update({
    where: { id: enquiryId },
    data: { allocationStatus: "ALLOCATED", allocatedAt: now, pendingReason: null },
  });
  await auditInTx(tx, {
    action: "LEAD_ALLOCATED",
    entityType: "enquiry",
    entityId: enquiryId,
    details: { serviceId, providerIds },
  });

  return {
    enquiryId,
    allocationStatus: "ALLOCATED",
    pendingReason: null,
    providers: providerIds.map((id) => ({ id, name: providerById.get(id)!.name })),
  };
}

/** Saves an enquiry and distributes it in one transaction. */
export async function submitEnquiry(
  input: EnquiryInput,
  options: AllocationOptions = {},
): Promise<AllocationResult> {
  const service = await db().service.findUnique({
    where: { id: input.serviceId },
    select: { id: true },
  });
  if (!service) {
    throw new AppError(400, "VALIDATION_ERROR", "Please check the submitted details", {
      serviceId: "Select a valid service",
    });
  }

  const result = await inTransaction(async (tx) => {
    // INSERT ... ON CONFLICT DO NOTHING. A simultaneous duplicate waits on the
    // unique index until the first one commits, then inserts no row.
    const [created] = await tx.enquiry.createManyAndReturn({
      data: [input],
      skipDuplicates: true,
      select: { id: true },
    });
    return created ? allocate(tx, created.id, input.serviceId, options) : null;
  });

  if (!result) {
    await audit({
      action: "DUPLICATE_ENQUIRY_REJECTED",
      entityType: "enquiry",
      details: { serviceId: input.serviceId },
    });
    throw new AppError(
      409,
      "DUPLICATE_ENQUIRY",
      "An enquiry already exists for this mobile number and service",
    );
  }
  return result;
}

/**
 * Tries one pending enquiry again under the normal rules. Concurrent retries
 * wait on the row lock; the loser sees ALLOCATED and does nothing.
 */
export function retryPendingEnquiry(enquiryId: string): Promise<AllocationResult> {
  return inTransaction(async (tx) => {
    const [enquiry] = await tx.$queryRaw<{ serviceId: number; status: string }[]>`
      SELECT service_id AS "serviceId", allocation_status::text AS status
      FROM enquiry WHERE id = ${enquiryId}::uuid FOR UPDATE`;
    if (!enquiry) throw new AppError(404, "NOT_FOUND", "Enquiry not found");
    if (enquiry.status === "PENDING") return allocate(tx, enquiryId, enquiry.serviceId, {});

    const assignments = await tx.leadAssignment.findMany({
      where: { enquiryId },
      select: { provider: { select: { id: true, name: true } } },
      orderBy: { providerId: "asc" },
    });
    return {
      enquiryId,
      allocationStatus: "ALLOCATED",
      pendingReason: null,
      providers: assignments.map((a) => a.provider),
    };
  });
}

/** Oldest first, one short transaction each, so waiting leads are served in order. */
export async function retryAllPending(limit = 50): Promise<AllocationResult[]> {
  const pending = await db().enquiry.findMany({
    where: { allocationStatus: "PENDING" },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: limit,
    select: { id: true },
  });
  const results: AllocationResult[] = [];
  for (const { id } of pending) results.push(await retryPendingEnquiry(id));
  return results;
}
