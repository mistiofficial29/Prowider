import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import {
  createSession,
  isCorrectPassword,
  isValidSession,
  requireEvaluator,
  SESSION_COOKIE,
  SESSION_SECONDS,
  signWebhook,
  verifyWebhook,
} from "@/lib/security";
import { nextPeriod } from "@/services/quota";
import { MAX_AUTOMATIC_ATTEMPTS, nextRetryDelaySeconds } from "@/services/notification";
import { peakOverlap } from "@/services/test-tools";

const now = 1_800_000_000_000;
const ts = String(now / 1000);

describe("webhook signature", () => {
  const body = '{"a":1}';
  it("accepts a correct signature", () =>
    expect(() => verifyWebhook(body, signWebhook(body, ts), ts, now)).not.toThrow());
  it.each([
    ["missing signature", body, null, ts],
    ["missing timestamp", body, signWebhook(body, ts), null],
    ["wrong length", body, "abcd", ts],
    ["not hex", body, "z".repeat(64), ts],
    ["wrong secret", body, signWebhook(body, ts, "other"), ts],
    ["changed body", '{"a":2}', signWebhook(body, ts), ts],
    ["changed timestamp", body, signWebhook(body, ts), String(now / 1000 + 1)],
    ["malformed timestamp", body, signWebhook(body, "soon"), "soon"],
    ["expired", body, signWebhook(body, String(now / 1000 - 301)), String(now / 1000 - 301)],
    ["far future", body, signWebhook(body, String(now / 1000 + 301)), String(now / 1000 + 301)],
  ])("rejects: %s", (_name, raw, signature, timestamp) =>
    expect(() => verifyWebhook(raw, signature, timestamp, now)).toThrow(),
  );
});

describe("evaluator session", () => {
  const request = (method: string, headers: Record<string, string>) =>
    new NextRequest("http://app.test/api/test-tools/x", {
      method,
      headers: { host: "app.test", ...headers },
    });
  it("accepts a fresh session and rejects expired or edited ones", () => {
    const token = createSession(now);
    expect(isValidSession(token, now)).toBe(true);
    expect(isValidSession(token, now + SESSION_SECONDS * 1000 + 1)).toBe(false);
    expect(isValidSession(token.replace(/^\d/, "9"), now)).toBe(false);
    expect(isValidSession(undefined, now)).toBe(false);
  });
  it("checks the password", () => {
    expect(isCorrectPassword("test-password-123")).toBe(true);
    expect(isCorrectPassword("test-password-12")).toBe(false);
  });
  it("requires a session, and the same origin for writes", () => {
    const cookie = `${SESSION_COOKIE}=${createSession()}`;
    expect(() => requireEvaluator(request("GET", {}))).toThrow(/sign in/i);
    expect(() => requireEvaluator(request("GET", { cookie: `${SESSION_COOKIE}=forged` }))).toThrow(
      /sign in/i,
    );
    expect(() => requireEvaluator(request("GET", { cookie }))).not.toThrow();
    expect(() => requireEvaluator(request("POST", { cookie }))).toThrow("Cross-origin");
    expect(() =>
      requireEvaluator(request("POST", { cookie, origin: "https://evil.test" })),
    ).toThrow("Cross-origin");
    expect(() =>
      requireEvaluator(request("POST", { cookie, origin: "http://app.test" })),
    ).not.toThrow();
  });
});

it("backs off exponentially and then stops", () => {
  expect([1, 2, 3, 4, MAX_AUTOMATIC_ATTEMPTS].map(nextRetryDelaySeconds)).toEqual([
    30,
    60,
    120,
    240,
    null,
  ]);
});

it("skips whole missed months on rollover", () => {
  const period = nextPeriod(new Date("2026-10-05T00:00:00Z"), new Date("2026-12-21T00:00:00Z"));
  expect(period.periodStart.toISOString()).toBe("2026-12-05T00:00:00.000Z");
  expect(period.periodEnd.toISOString()).toBe("2027-01-05T00:00:00.000Z");
});

it("measures real overlap", () => {
  expect(
    peakOverlap([
      { start: 0, end: 5 },
      { start: 1, end: 6 },
      { start: 2, end: 3 },
    ]),
  ).toBe(3);
  expect(
    peakOverlap([
      { start: 0, end: 1 },
      { start: 1, end: 2 },
    ]),
  ).toBe(1);
});
