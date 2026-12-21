import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { env } from "./env";
import { AppError } from "./errors";

/* ---------- Webhook signatures ---------- */

export const WEBHOOK_TOLERANCE_SECONDS = 300;

/** Signs `<timestamp>.<raw body>` so neither part can be changed or replayed later. */
export function signWebhook(
  rawBody: string,
  timestamp: string,
  secret = env().PAYMENT_WEBHOOK_SECRET,
) {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

/** Throws unless the request was signed with our secret within the replay window. */
export function verifyWebhook(
  rawBody: string,
  signature: string | null,
  timestamp: string | null,
  now = Date.now(),
) {
  const reject = (why: string) => new AppError(403, "INVALID_SIGNATURE", why);
  if (!signature || !timestamp) throw reject("Missing webhook signature or timestamp");
  if (!/^\d{10}$/.test(timestamp)) throw reject("Invalid webhook timestamp");
  if (Math.abs(now / 1000 - Number(timestamp)) > WEBHOOK_TOLERANCE_SECONDS) {
    throw reject("Webhook timestamp is outside the allowed window");
  }
  // timingSafeEqual throws on unequal lengths, so check the format first.
  if (!/^[0-9a-f]{64}$/i.test(signature)) throw reject("Invalid webhook signature");
  const expected = Buffer.from(signWebhook(rawBody, timestamp), "hex");
  if (!timingSafeEqual(expected, Buffer.from(signature, "hex")))
    throw reject("Invalid webhook signature");
}

/* ---------- Evaluator session ---------- */

export const SESSION_COOKIE = "prowider_session";
export const SESSION_SECONDS = 4 * 60 * 60;

const sessionMac = (payload: string) =>
  createHmac("sha256", env().SESSION_SECRET).update(`session.${payload}`).digest();

/** `<expiry in ms>.<signature>`: stateless, so it works on every instance. */
export function createSession(now = Date.now()) {
  const payload = String(now + SESSION_SECONDS * 1000);
  return `${payload}.${sessionMac(payload).toString("base64url")}`;
}

export function isValidSession(token: string | undefined, now = Date.now()) {
  const match = /^(\d{13})\.([\w-]{43})$/.exec(token ?? "");
  if (!match) return false;
  const given = Buffer.from(match[2], "base64url");
  const expected = sessionMac(match[1]);
  return (
    given.length === expected.length && timingSafeEqual(given, expected) && Number(match[1]) > now
  );
}

export function isCorrectPassword(password: string) {
  // Hashing first gives equal lengths, so timing reveals nothing about length.
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(password), digest(env().TEST_TOOLS_PASSWORD));
}

/** Rejects cross-site writes: a browser always sends Origin with a POST. */
export function requireSameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  let originHost: string | null = null;
  try {
    originHost = origin ? new URL(origin).host : null;
  } catch {
    // An unparsable Origin is treated as missing.
  }
  if (!originHost || originHost !== host) {
    throw new AppError(403, "FORBIDDEN", "Cross-origin requests are not allowed");
  }
}

/** Every private API route calls this before doing anything else. */
export function requireEvaluator(request: NextRequest) {
  if (!isValidSession(request.cookies.get(SESSION_COOKIE)?.value)) {
    throw new AppError(
      401,
      "UNAUTHENTICATED",
      "Your session is missing or expired. Sign in again.",
    );
  }
  if (request.method !== "GET") requireSameOrigin(request);
}
