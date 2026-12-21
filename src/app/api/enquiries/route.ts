import { after } from "next/server";
import { ok, readJson, route } from "@/lib/http";
import { enforceRateLimit } from "@/lib/rate-limit";
import { enquirySchema } from "@/lib/validation";
import { submitEnquiry } from "@/services/lead-distribution";
import { dispatchAfterResponse } from "@/services/notification";
import type { EnquiryResult } from "@/types/api";

export const runtime = "nodejs";
export const maxDuration = 60;

export const POST = route(async (request) => {
  await enforceRateLimit(request, "enquiry", 240, 60);
  const input = await readJson(request, enquirySchema);
  const { enquiryId, allocationStatus } = await submitEnquiry(input);

  // Outside the allocation transaction: a failed email can never undo a lead.
  if (allocationStatus === "ALLOCATED") after(() => dispatchAfterResponse(enquiryId));

  const message =
    allocationStatus === "ALLOCATED"
      ? "Enquiry submitted successfully"
      : "Enquiry received. We will match you with providers as soon as they are available.";
  return ok(message, { enquiryId, allocationStatus } satisfies EnquiryResult, 201);
});
