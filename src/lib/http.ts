import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { AppError } from "./errors";
import { describeError, log } from "./log";

const NO_STORE = { "Cache-Control": "no-store, max-age=0" };
const MAX_BODY_BYTES = 16 * 1024;

export function ok(message: string, data?: unknown, status = 200) {
  return NextResponse.json({ success: true, message, data }, { status, headers: NO_STORE });
}

function fail(error: AppError) {
  const headers: Record<string, string> = { ...NO_STORE };
  if (error.retryAfterSeconds) headers["Retry-After"] = String(error.retryAfterSeconds);
  return NextResponse.json(
    { success: false, message: error.message, code: error.code, fieldErrors: error.fieldErrors },
    { status: error.status, headers },
  );
}

const UNAVAILABLE_CODES = new Set([
  "P1001",
  "P1002",
  "P1008",
  "P1017",
  "P2024",
  "P2028",
  "P2034",
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "ENOTFOUND",
]);

function isUnavailable(error: unknown) {
  const { code, message } = (error ?? {}) as { code?: string; message?: string };
  return (
    (code !== undefined && UNAVAILABLE_CODES.has(code)) ||
    /ECONNREFUSED|ENOTFOUND|connection timeout|timeout exceeded when trying to connect|Connection terminated|Can't reach database/i.test(
      message ?? "",
    )
  );
}

/** Central error handling: every route handler is wrapped in this. */
export function route<Args extends unknown[]>(
  handler: (request: NextRequest, ...args: Args) => Promise<Response>,
) {
  return async (request: NextRequest, ...args: Args): Promise<Response> => {
    try {
      return await handler(request, ...args);
    } catch (error) {
      if (error instanceof AppError) return fail(error);
      if (error instanceof z.ZodError) {
        const fieldErrors: Record<string, string> = {};
        for (const issue of error.issues)
          fieldErrors[issue.path.join(".") || "body"] ??= issue.message;
        return fail(
          new AppError(400, "VALIDATION_ERROR", "Please check the submitted details", fieldErrors),
        );
      }
      log("error", "request_failed", {
        method: request.method,
        path: new URL(request.url).pathname,
        ...describeError(error),
      });
      return isUnavailable(error)
        ? fail(
            new AppError(
              503,
              "SERVICE_UNAVAILABLE",
              "The service is temporarily unavailable. Please try again.",
              undefined,
              5,
            ),
          )
        : fail(new AppError(500, "INTERNAL_ERROR", "Something went wrong. Please try again."));
    }
  };
}

/** Reads the exact request text while enforcing the size limit as bytes arrive. */
export async function readRawBody(request: Request): Promise<string> {
  const tooLarge = () => new AppError(400, "PAYLOAD_TOO_LARGE", "The request body is too large");
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) throw tooLarge();
  if (!request.body) return "";

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new AppError(400, "INVALID_JSON", "The request body must be valid JSON");
  }
}

export async function readJson<T extends z.ZodType>(
  request: Request,
  schema: T,
): Promise<z.output<T>> {
  return schema.parse(parseJson(await readRawBody(request)));
}

export function clientIp(request: Request): string {
  // Vercel overwrites x-forwarded-for, so clients cannot forge it there.
  return request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
}
