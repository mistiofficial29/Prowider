import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { pgConfig } from "../../src/lib/pg-config";
import { testDatabaseUrl } from "./test-db-url";

/** Rebuilds the test database from the real migration files. */
export default async function setup() {
  const client = new Client(pgConfig(testDatabaseUrl()));
  await client.connect();
  try {
    await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    const root = path.resolve("prisma/migrations");
    for (const name of readdirSync(root)
      .filter((n) => /^\d/.test(n))
      .sort()) {
      await client.query(readFileSync(path.join(root, name, "migration.sql"), "utf8"));
    }
  } finally {
    await client.end();
  }
}
