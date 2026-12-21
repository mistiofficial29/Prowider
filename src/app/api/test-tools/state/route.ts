import { ok, route } from "@/lib/http";
import { requireEvaluator } from "@/lib/security";
import { getToolState } from "@/services/test-tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (request) => {
  requireEvaluator(request);
  return ok("State loaded", await getToolState());
});
