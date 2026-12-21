import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

if (existsSync(".env")) {
  console.error(".env already exists. Edit it manually instead of overwriting credentials.");
  process.exit(1);
}

const terminal = createInterface({ input: stdin, output: stdout });
function validateDatabase(value) {
  const url = new URL(value);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.hostname ||
    url.pathname === "/"
  ) {
    throw new Error("Enter a complete PostgreSQL connection URL, including the database name.");
  }
  return url;
}
try {
  const database = (
    await terminal.question("DATABASE_URL (PostgreSQL app/pooler connection): ")
  ).trim();
  validateDatabase(database);
  const direct =
    (
      await terminal.question("DIRECT_URL (migration/session connection; Enter to reuse): ")
    ).trim() || database;
  validateDatabase(direct);
  const test = (
    await terminal.question(
      "TEST_DATABASE_URL (isolated database with 'test' in name; Enter to skip): ",
    )
  ).trim();
  if (test && !validateDatabase(test).pathname.toLowerCase().includes("test")) {
    throw new Error(
      "Test database name must contain 'test'. It will be wiped by integration/E2E tests.",
    );
  }
  if (test) {
    const identity = (url) => {
      const parsed = validateDatabase(url);
      return parsed.host + parsed.pathname;
    };
    if ([database, direct].some((url) => identity(url) === identity(test)))
      throw new Error("The test database must not be your application database.");
  }
  const secret = () => randomBytes(32).toString("hex");
  const password = randomBytes(18).toString("base64url");
  const values = {
    DATABASE_URL: database,
    DIRECT_URL: direct,
    TEST_DATABASE_URL: test,
    SESSION_SECRET: secret(),
    PAYMENT_WEBHOOK_SECRET: secret(),
    TEST_TOOLS_PASSWORD: password,
    APP_URL: "http://localhost:3000",
    NOTIFICATION_MODE: "simulation",
    SUBSCRIPTION_PRICE_MINOR: "99900",
    SUBSCRIPTION_CURRENCY: "INR",
  };
  writeFileSync(
    ".env",
    Object.entries(values)
      .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
      .join("\n") + "\n",
    { flag: "wx", mode: 0o600 },
  );
  console.log(
    "Created private .env. Find your evaluator password in TEST_TOOLS_PASSWORD. Never upload this file to GitHub.",
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : "Setup failed.");
  process.exitCode = 1;
} finally {
  terminal.close();
}
