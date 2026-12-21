import { expect, test, type Page } from "@playwright/test";
import { E2E_PASSWORD } from "../../playwright.config";

async function fillForm(page: Page, name: string, mobile: string, service: string) {
  await page.goto("/request-service");
  await page.getByLabel("Customer name").fill(name);
  await page.getByLabel("Mobile number").fill(mobile);
  await page.getByLabel("City").fill("Pune");
  await page.getByLabel("Service type").selectOption({ label: service });
  await page
    .getByLabel("Description of requirement")
    .fill("Synthetic request for the end-to-end test");
  await page.getByRole("button", { name: "Send enquiry" }).click();
}

async function signIn(page: Page, path = "/test-tools") {
  await page.goto(path);
  await page.getByLabel("Evaluator password").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("heading", { name: path === "/dashboard" ? "Provider dashboard" : "Results" }),
  ).toBeVisible();
}

const card = (page: Page, id: number) =>
  page.getByRole("article", { name: `Provider ${id}`, exact: true });

test("form shows inline errors and nothing is preselected", async ({ page }) => {
  await page.goto("/request-service");
  await expect(page.getByLabel("Service type")).toHaveValue("");
  await page.getByRole("button", { name: "Send enquiry" }).click();
  for (const message of [
    "Customer name is required",
    "Mobile number is required",
    "City is required",
    "Select a service",
  ]) {
    await expect(page.locator("main p", { hasText: message })).toBeVisible();
  }
  await expect(page.getByLabel("Customer name")).toBeFocused();
});

test("an open dashboard receives a new lead without a refresh", async ({ context }) => {
  const dashboard = await context.newPage();
  await signIn(dashboard, "/dashboard");
  await expect(dashboard.getByRole("article")).toHaveCount(8);
  await expect(card(dashboard, 1)).toContainText("10 leads left");
  let navigations = 0;
  dashboard.on("framenavigated", () => navigations++);

  const form = await context.newPage();
  await fillForm(form, "Live Update Demo", "98765 43210", "Service 1");
  await expect(form.getByText("Your enquiry is with three providers")).toBeVisible();

  for (const id of [1, 2, 3]) {
    await expect(card(dashboard, id)).toContainText("9 leads left");
    await expect(card(dashboard, id)).toContainText("Live Update Demo");
  }
  await expect(card(dashboard, 4)).toContainText("10 leads left");
  await expect(dashboard.getByRole("row", { name: /Live Update Demo/ })).toContainText(
    "+91 98765 43210",
  );
  expect(navigations).toBe(0);
});

test("a duplicate is explained and another service is accepted", async ({ page }) => {
  await fillForm(page, "Live Update Demo", "+91 98765-43210", "Service 1");
  await expect(
    page.getByRole("alert").filter({ hasText: "already sent an enquiry" }),
  ).toBeVisible();
  await fillForm(page, "Live Update Demo", "9876543210", "Service 2");
  await expect(page.getByText("Your enquiry is with three providers")).toBeVisible();
});

test("test tools need the password", async ({ page, request }) => {
  await page.goto("/test-tools");
  await expect(page.getByRole("button", { name: "Generate 20 leads at once" })).toHaveCount(0);
  expect((await request.get("/api/test-tools/state")).status()).toBe(401);
  expect(
    (
      await request.post("/api/test-tools/payments", {
        data: { scenario: "success", providerId: 1 },
      })
    ).status(),
  ).toBe(401);
  await page.getByLabel("Evaluator password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Incorrect password")).toBeVisible();
});

test("every test tool runs and passes", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page);
  page.on("dialog", (dialog) => dialog.accept());
  const latest = page.locator("ol > li > details").first();
  const run = async (button: string, title: string | RegExp) => {
    const entries = await page.locator("ol > li > details").count();
    await page.getByRole("button", { name: button, exact: true }).click();
    await expect(page.locator("ol > li > details")).toHaveCount(entries + 1, { timeout: 30_000 });
    await expect(latest.locator("summary").first()).toContainText(title);
    await expect(latest.locator("summary").first()).not.toContainText("Failed in");
  };

  await run("Generate 1 lead", /Passed in/);
  await run("Same mobile, 3 services", /Passed in/);
  await run("Generate 10 leads at once", /Passed in/);
  await run("Generate 20 leads at once", /Passed in/);
  await expect(latest).toContainText("20 of 20 were in flight together");
  await run("Submit 5 duplicates at once", /Passed in/);
  for (const button of [
    "Failed payment",
    "Invalid signatures",
    "Successful payment",
    "Duplicate webhook",
    "10 webhooks at once",
    "Pay for all providers",
  ]) {
    await run(button, /Passed in/);
  }
  await run("Fail notifications", /Passed in/);
  await run("Retry notifications", /Passed in/);
  await run("Deactivate Provider 1", "Provider 1 is now inactive");
  await run("Generate 1 lead", /Passed in/);
  await expect(latest.locator("dl")).toContainText(/Pending\s*1/);
  await run("Activate Provider 1", "Provider 1 is now active");
  await run("Retry pending leads", /Passed in/);
  await run("Run integrity checks", /Passed in/);

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Evaluator password")).toBeVisible();
});

test("search, service filter, provider filter and paging", async ({ page }) => {
  await signIn(page, "/dashboard");
  const rows = page.locator("tbody tr");
  await expect(rows).toHaveCount(10);
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByText(/^11 to/)).toBeVisible();

  await page.getByLabel("Search leads").fill("98765 43210");
  await expect(rows).toHaveCount(2);
  await page.getByLabel("Filter by service").selectOption({ label: "Service 2" });
  await expect(rows).toHaveCount(1);
  await page.getByLabel("Search leads").fill("nobody-has-this-name");
  await expect(page.getByText("No leads match these filters")).toBeVisible();

  await page.getByLabel("Search leads").fill("");
  await page.getByLabel("Filter by service").selectOption("");
  await page.getByRole("button", { name: "View leads for Provider 5" }).click();
  await expect(page.getByRole("heading", { name: "Leads received by Provider 5" })).toBeVisible();
  for (const row of await rows.all()) await expect(row).toContainText("Provider 5");
});

test("the dashboard subscribe button only creates a pending payment", async ({ page }) => {
  await signIn(page, "/dashboard");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Subscribe for Provider 8" }).click();
  await expect(page.getByRole("button", { name: "Payment pending for Provider 8" })).toBeDisabled();
});

for (const path of ["/", "/request-service", "/dashboard", "/test-tools"]) {
  for (const width of [360, 390, 768, 1024, 1440]) {
    test(`${path} has no sideways scroll at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      if (path === "/test-tools" || path === "/dashboard") await signIn(page, path);
      else await page.goto(path);
      if (path === "/dashboard") await expect(page.getByRole("article")).toHaveCount(8);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
      ).toBeLessThanOrEqual(0);
    });
  }
}

test("dashboard privacy, logout, and expired session", async ({ page, request }) => {
  await page.goto("/dashboard");
  await expect(page.getByLabel("Evaluator password")).toBeVisible();
  for (const url of ["/api/dashboard", "/api/leads", "/api/providers"]) {
    expect((await request.get(url)).status()).toBe(401);
  }
  expect((await request.post("/api/subscribe", { data: { providerId: 1 } })).status()).toBe(401);
  await signIn(page, "/dashboard");
  await expect(page.getByRole("article")).toHaveCount(8);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Evaluator password")).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);
  await signIn(page, "/dashboard");
  await page.context().clearCookies();
  // Polling must discard cached customer data after a lost session.
  await expect(page.getByLabel("Evaluator password")).toBeVisible({ timeout: 15_000 });
});

for (const width of [360, 390, 768, 1024, 1440]) {
  test(`evaluator login has no horizontal overflow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/dashboard");
    await expect(page.getByLabel("Evaluator password")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
  });
}
