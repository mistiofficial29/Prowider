import "server-only";
import { createHash } from "node:crypto";
import { db } from "./db";
import { AppError } from "./errors";
import { clientIp } from "./http";

/** Hashed so no raw IP addresses are stored. */
const keyFor = (scope: string, request: Request) =>
  `${scope}:${createHash("sha256").update(clientIp(request)).digest("hex").slice(0, 32)}`;

/**
 * Fixed-window limiter. The counter lives in PostgreSQL and is updated by one
 * atomic statement, so the limit is shared by all serverless instances.
 */
export async function enforceRateLimit(
  request: Request,
  scope: string,
  limit: number,
  windowSeconds: number,
) {
  const key = keyFor(scope, request);
  const [row] = await db().$queryRaw<{ count: number; retry_after: number }[]>`
    INSERT INTO rate_limit AS r (key, window_start, count) VALUES (${key}, now(), 1)
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN r.window_start <= now() - make_interval(secs => ${windowSeconds}::int) THEN 1 ELSE r.count + 1 END,
      window_start = CASE WHEN r.window_start <= now() - make_interval(secs => ${windowSeconds}::int) THEN now() ELSE r.window_start END
    RETURNING count, ceil(extract(epoch FROM window_start) + ${windowSeconds}::int - extract(epoch FROM now()))::int AS retry_after`;
  if (row.count > limit) {
    throw new AppError(
      429,
      "RATE_LIMITED",
      "Too many requests. Please try again shortly.",
      undefined,
      Math.max(1, row.retry_after),
    );
  }
}

export async function clearRateLimit(request: Request, scope: string) {
  await db().rateLimit.deleteMany({ where: { key: keyFor(scope, request) } });
}
