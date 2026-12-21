import { ok, readJson, route } from "@/lib/http";
import { requireEvaluator } from "@/lib/security";
import { paymentRunSchema } from "@/lib/validation";
import { ownBaseUrl, renewAllProviders, simulatePayment } from "@/services/test-tools";

export const runtime = "nodejs";
export const maxDuration = 60;

export const POST = route(async (request) => {
  requireEvaluator(request);
  const { scenario, providerId } = await readJson(request, paymentRunSchema);
  const baseUrl = ownBaseUrl(request.url);
  return ok(
    "Test finished",
    scenario === "renew-all" ? await renewAllProviders(baseUrl) : await simulatePayment(baseUrl, providerId, scenario),
  );
});
