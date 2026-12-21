import { ok, route } from "@/lib/http";
import { requireEvaluator } from "@/lib/security";
import { integrityReport } from "@/services/test-tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (request) => {
  requireEvaluator(request);
  return ok("Checks finished", await integrityReport());
});
