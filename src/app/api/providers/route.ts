import { ok, route } from "@/lib/http";
import { getProviders } from "@/services/dashboard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async () => ok("Providers loaded", await getProviders()));
