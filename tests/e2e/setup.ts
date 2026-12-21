import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client";
import { pgConfig } from "../../src/lib/pg-config";
import { seedDatabase } from "../../prisma/seed-data";
import rebuild from "../helpers/global-setup";
import { testDatabaseUrl } from "../helpers/test-db-url";

export default async function setup() {
  await rebuild();
  const db = new PrismaClient({ adapter: new PrismaPg(pgConfig(testDatabaseUrl(), 1)) });
  await seedDatabase(db);
  await db.$disconnect();
}
