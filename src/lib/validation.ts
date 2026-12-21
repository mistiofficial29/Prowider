import { z } from "zod";

/**
 * Returns the number as E.164 (+91XXXXXXXXXX), or null when it is not a valid
 * Indian mobile number. "99999 99999", "09999999999" and "+91-99999-99999" all
 * become the same value, so formatting cannot bypass duplicate prevention.
 */
export function normalizeMobile(input: string): string | null {
  const compact = input.trim().replace(/[\s().-]/g, "");
  const match = /^(?:\+91|0091|91|0)?([6-9]\d{9})$/.exec(compact);
  return match ? `+91${match[1]}` : null;
}

export function formatMobile(e164: string): string {
  return e164.replace(/^\+91(\d{5})(\d{5})$/, "+91 $1 $2");
}

const text = (label: string, min: number, max: number) =>
  z
    .string({ error: `${label} is required` })
    // Control characters have no place in these fields; PostgreSQL rejects NUL.
    .transform((v) => v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim())
    .pipe(
      z
        .string()
        .min(1, `${label} is required`)
        .min(min, `${label} must be at least ${min} characters`)
        .max(max, `${label} must be at most ${max} characters`),
    );

export const enquirySchema = z.object({
  customerName: text("Customer name", 2, 100),
  mobileNumber: z
    .string({ error: "Mobile number is required" })
    .trim()
    .min(1, "Mobile number is required")
    .max(25, "Enter a valid 10-digit mobile number")
    .transform((value, ctx) => {
      const normalized = normalizeMobile(value);
      if (normalized) return normalized;
      ctx.addIssue({ code: "custom", message: "Enter a valid 10-digit mobile number" });
      return z.NEVER;
    }),
  city: text("City", 2, 80),
  serviceId: z.coerce
    .number({ error: "Select a service" })
    .int("Select a service")
    .min(1, "Select a service")
    .max(2_147_483_647, "Select a service"),
  description: text("Description", 10, 1000),
});
export type EnquiryInput = z.output<typeof enquirySchema>;

const id = z.coerce.number().int().positive().max(2_147_483_647);

export const PAGE_SIZES = [10, 25, 50] as const;

export const leadQuerySchema = z.object({
  status: z.enum(["ALLOCATED", "PENDING"]).default("ALLOCATED"),
  search: z.string().trim().max(100).default(""),
  serviceId: id.optional(),
  providerId: id.optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce
    .number()
    .refine((n) => (PAGE_SIZES as readonly number[]).includes(n), "Unsupported page size")
    .default(10),
});
export type LeadQuery = z.output<typeof leadQuerySchema>;

export const subscribeSchema = z.strictObject({ providerId: id });

export const webhookSchema = z.object({
  eventId: z.string().min(1).max(100),
  eventType: z.enum(["payment.success", "payment.failed"]),
  paymentId: z.string().min(1).max(100),
  amount: z.number().int().positive(),
  currency: z.string().length(3),
});
export type WebhookPayload = z.output<typeof webhookSchema>;

export const loginSchema = z.object({ password: z.string().min(1, "Enter the password").max(200) });

export const leadRunSchema = z.object({
  count: z.union([z.literal(1), z.literal(10), z.literal(20)]),
  service: z.union([z.literal("mixed"), z.literal(1), z.literal(2), z.literal(3)]),
});
export const duplicateRunSchema = z.object({
  mode: z.enum(["same-service", "different-services"]),
  serviceId: id.default(1),
});
export const paymentRunSchema = z.object({
  scenario: z.enum([
    "success",
    "failed",
    "duplicate",
    "concurrent-duplicate",
    "invalid-signature",
    "renew-all",
  ]),
  providerId: id,
});
export const providerStatusSchema = z.object({ providerId: id, isActive: z.boolean() });
export const notificationFailureSchema = z.object({ serviceId: id });
