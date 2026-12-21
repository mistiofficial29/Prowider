import { ok, readJson, route } from "@/lib/http";
import { requireEvaluator } from "@/lib/security";
import { leadRunSchema } from "@/lib/validation";
import { generateLeads, ownBaseUrl } from "@/services/test-tools";

export const runtime = "nodejs";
export const maxDuration = 60;

export const POST = route(async (request) => {
  requireEvaluator(request);
  const { count, service } = await readJson(request, leadRunSchema);
  return ok("Test finished", await generateLeads(ownBaseUrl(request.url), count, service));
});
