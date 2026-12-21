import { requireEvaluator } from "@/lib/security";
import { ok, route } from "@/lib/http";
import { getProviders } from "@/services/dashboard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (request) => {
  requireEvaluator(request);
  return ok("Providers loaded", await getProviders());
});
