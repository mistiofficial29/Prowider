import { AppError } from "@/lib/errors";
import { ok, readJson, route } from "@/lib/http";
import { clearRateLimit, enforceRateLimit } from "@/lib/rate-limit";
import {
  createSession,
  isCorrectPassword,
  requireSameOrigin,
  SESSION_COOKIE,
  SESSION_SECONDS,
} from "@/lib/security";
import { loginSchema } from "@/lib/validation";

export const runtime = "nodejs";

const cookie = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict",
  path: "/",
} as const;

export const POST = route(async (request) => {
  requireSameOrigin(request);
  await enforceRateLimit(request, "login", 10, 15 * 60);
  const { password } = await readJson(request, loginSchema);
  if (!isCorrectPassword(password))
    throw new AppError(401, "UNAUTHENTICATED", "Incorrect password");
  await clearRateLimit(request, "login");
  const response = ok("Signed in");
  response.cookies.set(SESSION_COOKIE, createSession(), { ...cookie, maxAge: SESSION_SECONDS });
  return response;
});

export const DELETE = route(async (request) => {
  requireSameOrigin(request);
  const response = ok("Signed out");
  response.cookies.set(SESSION_COOKIE, "", { ...cookie, maxAge: 0 });
  return response;
});
