import { AppError } from "@/lib/errors";
import { ok, parseJson, readRawBody, route } from "@/lib/http";
import { enforceRateLimit } from "@/lib/rate-limit";
import { verifyWebhook } from "@/lib/security";
import { webhookSchema } from "@/lib/validation";
import { audit } from "@/services/audit";
import { processPaymentEvent } from "@/services/payment-webhook";

export const runtime = "nodejs";

export const POST = route(async (request) => {
  const rawBody = await readRawBody(request);

  // Verify first: until this passes, the body is untrusted text.
  try {
    verifyWebhook(
      rawBody,
      request.headers.get("x-webhook-signature"),
      request.headers.get("x-webhook-timestamp"),
    );
  } catch (error) {
    // Only rejected calls count towards a limit; a real gateway is never blocked.
    await enforceRateLimit(request, "webhook-rejected", 60, 60);
    await rejected(error);
    throw error;
  }

  const event = webhookSchema.parse(parseJson(rawBody));
  try {
    const result = await processPaymentEvent(event);
    return ok(result.outcome, { duplicate: result.duplicate });
  } catch (error) {
    await rejected(error);
    throw error;
  }
});

async function rejected(error: unknown) {
  if (error instanceof AppError) {
    await audit({
      action: "INVALID_WEBHOOK_REJECTED",
      entityType: "webhook",
      details: { code: error.code, reason: error.message },
    });
  }
}
