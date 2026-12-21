import { ok, readJson, route } from "@/lib/http";
import { requireEvaluator } from "@/lib/security";
import { duplicateRunSchema } from "@/lib/validation";
import { ownBaseUrl, sameMobileDifferentServices, submitDuplicates } from "@/services/test-tools";

export const runtime = "nodejs";
export const maxDuration = 60;

export const POST = route(async (request) => {
  requireEvaluator(request);
  const { mode, serviceId } = await readJson(request, duplicateRunSchema);
  const baseUrl = ownBaseUrl();
  return ok(
    "Test finished",
    mode === "same-service"
      ? await submitDuplicates(baseUrl, serviceId)
      : await sameMobileDifferentServices(baseUrl),
  );
});
