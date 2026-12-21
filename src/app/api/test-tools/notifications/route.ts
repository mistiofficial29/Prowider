import { ok, readJson, route } from "@/lib/http";
import { requireEvaluator } from "@/lib/security";
import { notificationFailureSchema } from "@/lib/validation";
import { retryNotifications, simulateNotificationFailure } from "@/services/test-tools";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Creates a lead whose notifications fail on the first attempt. */
export const POST = route(async (request) => {
  requireEvaluator(request);
  const { serviceId } = await readJson(request, notificationFailureSchema);
  return ok("Test finished", await simulateNotificationFailure(serviceId));
});

/** Retries failed, waiting and stuck notifications now. */
export const PUT = route(async (request) => {
  requireEvaluator(request);
  return ok("Retry finished", await retryNotifications());
});
