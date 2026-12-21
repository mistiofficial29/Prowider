import { requireEvaluator } from "@/lib/security";
import { ok, readJson, route } from "@/lib/http";
import { enforceRateLimit } from "@/lib/rate-limit";
import { subscribeSchema } from "@/lib/validation";
import { requestSubscription } from "@/services/subscription";

export const runtime = "nodejs";

export const POST = route(async (request) => {
  requireEvaluator(request);
  await enforceRateLimit(request, "subscribe", 60, 60);
  const { providerId } = await readJson(request, subscribeSchema);
  const payment = await requestSubscription(providerId);
  return payment.reused
    ? ok("An unpaid subscription request already exists", payment)
    : ok("Subscription requested. It activates after payment is confirmed.", payment, 201);
});
