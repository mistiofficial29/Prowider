import type { ApiResponse } from "@/types/api";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly fieldErrors: Record<string, string> = {},
  ) {
    super(message);
  }
}

export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<{ message: string; data: T }> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      cache: "no-store",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Could not reach the server. Check your connection and try again.", 0);
  }
  const result = (await response.json().catch(() => null)) as ApiResponse<T> | null;
  if (!response.ok || !result?.success) {
    // A full reload discards cached customer records and evaluates access on the server again.
    if (
      response.status === 401 &&
      path !== "/api/test-tools/session" &&
      typeof window !== "undefined"
    ) {
      window.location.reload();
    }
    throw new ApiError(
      result?.message ?? "The server returned an unexpected response. Try again.",
      response.status,
      result?.fieldErrors,
    );
  }
  return { message: result.message, data: result.data as T };
}

/** True for a lead received just before the last refresh, so only new rows light up. */
export const isNew = (receivedAt: string, refreshedAt: number) =>
  refreshedAt - Date.parse(receivedAt) < 8000;

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
export const formatTime = (value: string | number) =>
  new Date(value).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
