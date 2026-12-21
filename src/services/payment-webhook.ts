import "server-only";
import { inTransaction, type Tx } from "@/lib/db";
import { addMonthsUtc } from "@/lib/dates";
import { AppError } from "@/lib/errors";
import type { WebhookPayload } from "@/lib/validation";
import { auditInTx } from "./audit";
import { lockProviders, startPaidPeriod, type LockedProvider } from "./quota";

export interface WebhookOutcome {
  duplicate: boolean;
  outcome: string;
}

/**
 * Applies a payment event whose signature has already been verified.
 *
 * Two separate guards make it idempotent:
 *  - payment_event.external_event_id is unique, so one event is handled once;
 *  - SUCCESS is a final payment state checked under a row lock, so a second
 *    event id for the same payment changes nothing either.
 */
export function processPaymentEvent(event: WebhookPayload): Promise<WebhookOutcome> {
  return inTransaction(async (tx) => {
    const reference = await tx.payment.findUnique({
      where: { externalPaymentId: event.paymentId },
      select: { id: true, providerId: true },
    });
    if (!reference) throw new AppError(404, "NOT_FOUND", "Unknown payment reference");

    // Provider first, as everywhere else. This also serializes the payment row.
    const [provider] = await lockProviders(tx, [reference.providerId]);
    await tx.$queryRaw`SELECT id FROM payment WHERE id = ${reference.id}::uuid FOR UPDATE`;
    const payment = await tx.payment.findUniqueOrThrow({ where: { id: reference.id } });

    if (payment.amount !== event.amount || payment.currency !== event.currency) {
      throw new AppError(400, "PAYMENT_MISMATCH", "Payment amount or currency does not match");
    }

    const now = new Date();
    const [recorded] = await tx.paymentEvent.createManyAndReturn({
      data: [
        {
          externalEventId: event.eventId,
          paymentId: payment.id,
          eventType: event.eventType,
          processingStatus: "IGNORED",
          outcome: "Received",
          payload: { ...event },
          processedAt: now,
        },
      ],
      skipDuplicates: true,
      select: { id: true },
    });
    if (!recorded) {
      await auditInTx(tx, {
        action: "DUPLICATE_WEBHOOK_IGNORED",
        entityType: "payment",
        entityId: payment.id,
        details: { eventId: event.eventId },
      });
      return { duplicate: true, outcome: "Event was already processed" };
    }

    const finish = async (processed: boolean, outcome: string): Promise<WebhookOutcome> => {
      await tx.paymentEvent.update({
        where: { id: recorded.id },
        data: { processingStatus: processed ? "PROCESSED" : "IGNORED", outcome },
      });
      const action = !processed
        ? "DUPLICATE_WEBHOOK_IGNORED"
        : event.eventType === "payment.success"
          ? "PAYMENT_PROCESSED"
          : "PAYMENT_FAILED";
      await auditInTx(tx, {
        action,
        entityType: "payment",
        entityId: payment.id,
        details: { eventId: event.eventId, outcome },
      });
      return { duplicate: !processed, outcome };
    };

    // SUCCESS is final: a repeat, or a late failure event, cannot change it.
    if (payment.status === "SUCCESS")
      return finish(false, "Payment already succeeded; nothing changed");

    if (event.eventType === "payment.failed") {
      if (payment.status === "FAILED")
        return finish(false, "Payment already marked as failed; nothing changed");
      await tx.payment.update({
        where: { id: payment.id },
        data: { status: "FAILED", processedAt: now },
      });
      await tx.subscription.update({
        where: { id: payment.subscriptionId },
        data: { status: "FAILED" },
      });
      return finish(true, "Payment failed; subscription not activated and quota unchanged");
    }

    await tx.payment.update({
      where: { id: payment.id },
      data: { status: "SUCCESS", processedAt: now },
    });
    await activateSubscription(tx, provider, payment.subscriptionId, now);
    return finish(true, `Subscription activated; quota reset to ${provider.monthlyQuota}`);
  });
}

async function activateSubscription(
  tx: Tx,
  provider: LockedProvider,
  subscriptionId: string,
  now: Date,
) {
  // The new subscription replaces any current one (one ACTIVE row per provider).
  await tx.subscription.updateMany({
    where: { providerId: provider.id, status: "ACTIVE" },
    data: { status: "EXPIRED", expiresAt: now },
  });
  await tx.subscription.update({
    where: { id: subscriptionId },
    data: { status: "ACTIVE", startsAt: now, expiresAt: addMonthsUtc(now, 1) },
  });
  if (!provider.isActive)
    await tx.provider.update({ where: { id: provider.id }, data: { isActive: true } });
  await startPaidPeriod(tx, provider, now);
}
