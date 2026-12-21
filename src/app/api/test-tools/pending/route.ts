import { after } from "next/server";
import { ok, route } from "@/lib/http";
import { requireEvaluator } from "@/lib/security";
import { dispatchAfterResponse } from "@/services/notification";
import { retryPending } from "@/services/test-tools";

export const runtime = "nodejs";
export const maxDuration = 60;

export const POST = route(async (request) => {
  requireEvaluator(request);
  const result = await retryPending();
  after(() => dispatchAfterResponse());
  return ok("Retry finished", result);
});
