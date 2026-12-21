import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { createSession, SESSION_COOKIE } from "@/lib/security";
import { getDashboard, getLeads } from "@/services/dashboard";
import { leadQuerySchema } from "@/lib/validation";
import { enquiry, resetDatabase, submit } from "../helpers/db";

vi.mock("next/server", async (original) => ({
  ...(await original<object>()),
  after: (work: () => unknown) => void work(),
}));

beforeEach(resetDatabase);

const call = (
  method: string,
  body?: unknown,
  headers: Record<string, string> = {},
  path = "/api/x",
) =>
  new NextRequest(`http://localhost${path}`, {
    method,
    headers: { host: "localhost", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const evaluatorHeaders = () => ({
  origin: "http://localhost",
  cookie: `${SESSION_COOKIE}=${createSession()}`,
});

const form = {
  customerName: "Asha Demo",
  mobileNumber: "99999 99999",
  city: "Pune",
  serviceId: 1,
  description: "Need a quote for my home",
};

describe("POST /api/enquiries", () => {
  it("creates, rejects a differently formatted duplicate, and allows another service", async () => {
    const { POST } = await import("@/app/api/enquiries/route");
    const created = await POST(call("POST", form));
    expect(created.status).toBe(201);
    expect(created.headers.get("cache-control")).toContain("no-store");
    expect(await created.json()).toMatchObject({
      success: true,
      data: { allocationStatus: "ALLOCATED" },
    });
    const duplicate = await POST(call("POST", { ...form, mobileNumber: "+91-9999999999" }));
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toMatchObject({ success: false, code: "DUPLICATE_ENQUIRY" });
    expect((await POST(call("POST", { ...form, serviceId: 2 }))).status).toBe(201);
  });
  it("returns field errors for missing, invalid and unknown values", async () => {
    const { POST } = await import("@/app/api/enquiries/route");
    const missing = await POST(call("POST", {}));
    expect(missing.status).toBe(400);
    expect(Object.keys((await missing.json()).fieldErrors).sort()).toEqual([
      "city",
      "customerName",
      "description",
      "mobileNumber",
      "serviceId",
    ]);
    expect((await POST(call("POST", { ...form, mobileNumber: "123" }))).status).toBe(400);
    expect((await POST(call("POST", { ...form, serviceId: 42 }))).status).toBe(400);
    expect(await db().enquiry.count()).toBe(0);
  });
  it("limits requests per client", async () => {
    const { POST } = await import("@/app/api/enquiries/route");
    await POST(call("POST", {}));
    await db().rateLimit.updateMany({ data: { count: 240 } });
    const limited = await POST(call("POST", form));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});

it("POST /api/subscribe refuses client-supplied status or amount", async () => {
  const { POST } = await import("@/app/api/subscribe/route");
  expect(
    (await POST(call("POST", { providerId: 1, status: "SUCCESS", amount: 1 }, evaluatorHeaders())))
      .status,
  ).toBe(400);
  const response = await POST(call("POST", { providerId: 1 }, evaluatorHeaders()));
  expect(response.status).toBe(201);
  expect(await response.json()).toMatchObject({ data: { status: "PENDING", amount: 99900 } });
  expect(await db().subscription.count({ where: { status: "ACTIVE" } })).toBe(0);
});

describe("dashboard data", () => {
  it("counts enquiries and assignments separately, from the database", async () => {
    await submit(1);
    await submit(3);
    const { overview, providers } = await getDashboard();
    expect(overview).toMatchObject({
      totalEnquiries: 2,
      allocatedEnquiries: 2,
      pendingEnquiries: 0,
      totalAssignments: 6,
      activeProviders: 8,
      availableQuota: 74,
    });
    expect(providers).toHaveLength(8);
    expect(providers[0]).toMatchObject({
      name: "Provider 1",
      services: ["Service 1", "Service 3"],
      quotaLimit: 10,
      usedQuota: 2,
      remainingQuota: 8,
      totalLeads: 2,
      subscriptionStatus: "NONE",
    });
    expect(providers[0].recentLeads).toHaveLength(2);
  });
  it("searches, filters, pages and sorts in the database", async () => {
    for (let i = 0; i < 12; i++)
      await submit((i % 2) + 1, {
        customerName: `Person ${i}`,
        city: i === 3 ? "100% Town" : "Pune",
      });
    const target = enquiry(3, { customerName: "Zoya Unique" });
    await submit(3, target);
    const find = async (query: object) => getLeads(leadQuerySchema.parse(query));

    const all = await find({});
    expect([all.total, all.items.length, all.totalPages]).toEqual([13, 10, 2]);
    expect(all.items[0].customerName).toBe("Zoya Unique");
    expect((await find({ page: 2 })).items).toHaveLength(3);
    expect((await find({ search: "zoya" })).total).toBe(1);
    expect(
      (await find({ search: target.mobileNumber.slice(3, 8) + " " + target.mobileNumber.slice(8) }))
        .total,
    ).toBe(1);
    expect((await find({ search: "%" })).total).toBe(1);
    expect((await find({ search: "_" })).total).toBe(0);
    expect((await find({ serviceId: 1 })).total).toBe(6);
    expect((await find({ providerId: 5 })).total).toBe(6);
    expect((await find({ status: "PENDING" })).total).toBe(0);
  });
});

describe("test tools authorization", () => {
  const routes = {
    leads: "POST",
    duplicates: "POST",
    payments: "POST",
    providers: "PATCH",
    pending: "POST",
    notifications: "PUT",
    integrity: "GET",
    state: "GET",
  } as const;
  it.each(Object.entries(routes))(
    "%s rejects missing and forged sessions",
    async (name, method) => {
      const handlers = await import(`../../src/app/api/test-tools/${name}/route.ts`);
      for (const cookie of ["", `${SESSION_COOKIE}=9999999999999.${"A".repeat(43)}`]) {
        const response = await handlers[method](
          call(method, method === "GET" ? undefined : {}, { origin: "http://localhost", cookie }),
        );
        expect(response.status).toBe(401);
      }
    },
  );
  it("rejects a cross-site write even with a valid session", async () => {
    const { PATCH } = await import("@/app/api/test-tools/providers/route");
    const cookie = `${SESSION_COOKIE}=${createSession()}`;
    const body = { providerId: 1, isActive: false };
    expect((await PATCH(call("PATCH", body, { cookie, origin: "https://evil.test" }))).status).toBe(
      403,
    );
    expect((await PATCH(call("PATCH", body, { cookie, origin: "http://localhost" }))).status).toBe(
      200,
    );
  });
  it("signs in with the password only, and limits guesses", async () => {
    const { POST } = await import("@/app/api/test-tools/session/route");
    const login = (password: string) =>
      POST(call("POST", { password }, { origin: "http://localhost" }));
    const good = await login("test-password-123");
    expect(good.status).toBe(200);
    expect(good.headers.get("set-cookie")).toMatch(/HttpOnly.*SameSite=strict/i);
    for (let i = 0; i < 10; i++) expect((await login("wrong")).status).toBe(401);
    expect((await login("wrong")).status).toBe(429);
  });
});

describe("shared dashboard and subscription authorization", () => {
  it.each(["dashboard", "providers", "leads"])(
    "%s rejects missing, expired and forged sessions without returning data",
    async (name) => {
      const { GET } = await import(`../../src/app/api/${name}/route.ts`);
      for (const token of ["", "forged", createSession(Date.now() - 5 * 60 * 60 * 1000)]) {
        const response = await GET(
          call("GET", undefined, { cookie: `${SESSION_COOKIE}=${token}` }),
        );
        expect(response.status).toBe(401);
        expect(await response.json()).not.toHaveProperty("data");
      }
      expect((await GET(call("GET", undefined, evaluatorHeaders()))).status).toBe(200);
    },
  );
  it("blocks missing, expired and cross-origin subscription requests", async () => {
    const { POST } = await import("@/app/api/subscribe/route");
    const input = { providerId: 1 };
    expect((await POST(call("POST", input))).status).toBe(401);
    expect(
      (
        await POST(
          call("POST", input, {
            cookie: `${SESSION_COOKIE}=${createSession(Date.now() - 5 * 60 * 60 * 1000)}`,
            origin: "http://localhost",
          }),
        )
      ).status,
    ).toBe(401);
    expect(
      (await POST(call("POST", input, { ...evaluatorHeaders(), origin: "https://evil.test" })))
        .status,
    ).toBe(403);
    expect(await db().payment.count()).toBe(0);
  });
});
