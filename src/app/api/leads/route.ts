import { requireEvaluator } from "@/lib/security";
import { ok, route } from "@/lib/http";
import { leadQuerySchema } from "@/lib/validation";
import { getLeads } from "@/services/dashboard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (request) => {
  requireEvaluator(request);
  // Empty parameters mean "not filtered".
  const params = Object.fromEntries(
    [...request.nextUrl.searchParams].filter(([, value]) => value !== ""),
  );
  return ok("Leads loaded", await getLeads(leadQuerySchema.parse(params)));
});
