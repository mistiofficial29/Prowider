import { ok, readJson, route } from "@/lib/http";
import { requireEvaluator, SESSION_COOKIE } from "@/lib/security";
import { paymentRunSchema } from "@/lib/validation";
import { ownBaseUrl, renewAllProviders, simulatePayment } from "@/services/test-tools";

export const runtime = "nodejs";
export const maxDuration = 60;

export const POST = route(async (request) => {
  requireEvaluator(request);
  const { scenario, providerId } = await readJson(request, paymentRunSchema);
  const session = request.cookies.get(SESSION_COOKIE)!.value;
  const baseUrl = ownBaseUrl();
  return ok(
    "Test finished",
    scenario === "renew-all"
      ? await renewAllProviders(baseUrl, session)
      : await simulatePayment(baseUrl, providerId, scenario, session),
  );
});
