import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { pgConfig } from "../src/lib/pg-config";
import { seedDatabase } from "./seed-data";

const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!url) throw new Error("Set DIRECT_URL or DATABASE_URL before seeding");

const db = new PrismaClient({ adapter: new PrismaPg(pgConfig(url, 1)) });
seedDatabase(db)
  .then((summary) => console.log("Seed complete:", summary))
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
