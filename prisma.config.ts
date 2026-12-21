import "dotenv/config";
import { defineConfig } from "prisma/config";

// Migrations need a session-level connection (DIRECT_URL). The app itself uses
// DATABASE_URL, which may point at a transaction pooler. The URL is optional
// here so that `prisma generate` works in builds that have no database access.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations", seed: "node --import tsx prisma/seed.ts" },
  datasource: { url: process.env.DIRECT_URL || process.env.DATABASE_URL || "" },
});
