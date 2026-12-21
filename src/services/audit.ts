import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db, type Tx } from "@/lib/db";
import { describeError, log } from "@/lib/log";

export type AuditAction =
  | "LEAD_ALLOCATED"
  | "LEAD_PENDING"
  | "DUPLICATE_ENQUIRY_REJECTED"
  | "PAYMENT_PROCESSED"
  | "PAYMENT_FAILED"
  | "DUPLICATE_WEBHOOK_IGNORED"
  | "INVALID_WEBHOOK_REJECTED"
  | "NOTIFICATION_FAILED"
  | "NOTIFICATION_RETRIED"
  | "PROVIDER_STATUS_CHANGED";

interface AuditEntry {
  action: AuditAction;
  entityType: string;
  entityId?: string;
  /** Ids and outcomes only: no names, phone numbers or secrets. */
  details?: Prisma.InputJsonObject;
}

/** Part of the caller's transaction: recorded only if the change commits. */
export const auditInTx = (tx: Tx, entry: AuditEntry) => tx.auditLog.create({ data: entry });

/** For rejected requests, where a logging problem must not change the response. */
export async function audit(entry: AuditEntry) {
  try {
    await db().auditLog.create({ data: entry });
  } catch (error) {
    log("error", "audit_write_failed", { action: entry.action, ...describeError(error) });
  }
}
