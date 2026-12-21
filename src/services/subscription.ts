import "server-only";
import { randomUUID } from "node:crypto";
import { inTransaction } from "@/lib/db";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { auditInTx } from "./audit";
import { lockProviders } from "./quota";

export interface PendingPayment {
  externalPaymentId: string;
  subscriptionId: string;
  providerId: number;
  providerName: string;
  amount: number;
  currency: string;
  status: "PENDING";
  reused: boolean;
}

/**
 * Creates a PENDING subscription and payment. Nothing is activated here: only a
 * verified webhook can do that. The price always comes from server config. An
 * unpaid request is reused, so repeated clicks do not pile up payments.
 */
export function requestSubscription(providerId: number): Promise<PendingPayment> {
  const { SUBSCRIPTION_PRICE_MINOR: amount, SUBSCRIPTION_CURRENCY: currency } = env();
  return inTransaction(async (tx) => {
    const [provider] = await lockProviders(tx, [providerId]);
    if (!provider) throw new AppError(404, "NOT_FOUND", "Provider not found");
    const base = {
      providerId,
      providerName: provider.name,
      amount,
      currency,
      status: "PENDING" as const,
    };

    const open = await tx.payment.findFirst({
      where: { providerId, status: "PENDING", amount, currency },
      orderBy: { createdAt: "desc" },
    });
    if (open) {
      return {
        ...base,
        externalPaymentId: open.externalPaymentId,
        subscriptionId: open.subscriptionId,
        reused: true,
      };
    }

    const subscription = await tx.subscription.create({ data: { providerId } });
    const externalPaymentId = `pay_${randomUUID().replaceAll("-", "")}`;
    await tx.payment.create({
      data: { providerId, subscriptionId: subscription.id, externalPaymentId, amount, currency },
    });
    return { ...base, externalPaymentId, subscriptionId: subscription.id, reused: false };
  });
}

/** Takes the same provider lock as allocation, so it never lands mid-allocation. */
export function setProviderActive(providerId: number, isActive: boolean) {
  return inTransaction(async (tx) => {
    const [provider] = await lockProviders(tx, [providerId]);
    if (!provider) throw new AppError(404, "NOT_FOUND", "Provider not found");
    if (provider.isActive !== isActive) {
      await tx.provider.update({ where: { id: providerId }, data: { isActive } });
      await auditInTx(tx, {
        action: "PROVIDER_STATUS_CHANGED",
        entityType: "provider",
        entityId: String(providerId),
        details: { isActive },
      });
    }
    return { id: provider.id, name: provider.name, isActive };
  });
}
