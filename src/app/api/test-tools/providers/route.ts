import { ok, readJson, route } from "@/lib/http";
import { requireEvaluator } from "@/lib/security";
import { providerStatusSchema } from "@/lib/validation";
import { setProviderActive } from "@/services/subscription";

export const runtime = "nodejs";

export const PATCH = route(async (request) => {
  requireEvaluator(request);
  const { providerId, isActive } = await readJson(request, providerStatusSchema);
  const provider = await setProviderActive(providerId, isActive);
  return ok(`${provider.name} is now ${provider.isActive ? "active" : "inactive"}`, provider);
});
