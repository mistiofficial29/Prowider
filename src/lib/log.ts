type Level = "info" | "warn" | "error";

/** One JSON object per line. Never pass customer details or secrets here. */
export function log(level: Level, event: string, fields: Record<string, unknown> = {}) {
  console[level](JSON.stringify({ time: new Date().toISOString(), level, event, ...fields }));
}

export function describeError(error: unknown) {
  if (!(error instanceof Error)) return { error: "Unknown error" };
  const code = (error as { code?: unknown }).code;
  return { error: error.name, code: typeof code === "string" ? code : undefined, stack: error.stack };
}
