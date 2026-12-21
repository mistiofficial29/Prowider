import "server-only";
import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  PAYMENT_WEBHOOK_SECRET: z.string().min(32, "must be at least 32 characters"),
  TEST_TOOLS_PASSWORD: z.string().min(12, "must be at least 12 characters"),
  SESSION_SECRET: z.string().min(32, "must be at least 32 characters"),
  SUBSCRIPTION_PRICE_MINOR: z.coerce.number().int().positive().default(99900),
  SUBSCRIPTION_CURRENCY: z.string().length(3).toUpperCase().default("INR"),
  NOTIFICATION_MODE: z.literal("simulation").default("simulation"),
});

let cached: z.infer<typeof schema> | undefined;

/** Validated on first use, not at import, so a build needs no secrets. */
export function env() {
  if (cached) return cached;
  const result = schema.safeParse(process.env);
  if (!result.success) {
    // Names and rules only. Values never reach the message.
    const problems = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${problems}`);
  }
  cached = result.data;
  return cached;
}
