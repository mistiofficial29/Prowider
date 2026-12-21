import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@/generated/prisma/client";
import { env } from "./env";
import { pgConfig } from "./pg-config";

export type Tx = Prisma.TransactionClient;

const globalForDb = globalThis as unknown as { prowiderDb?: PrismaClient };

/** One client (one small connection pool) per server instance. */
export function db(): PrismaClient {
  globalForDb.prowiderDb ??= new PrismaClient({
    adapter: new PrismaPg(pgConfig(env().DATABASE_URL, 5)),
  });
  return globalForDb.prowiderDb;
}

const MAX_ATTEMPTS = 4;

/** Deadlock, serialization failure, or Prisma's name for the same conflicts. */
export function isTransientConflict(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return true;
  const text = JSON.stringify(error, Object.getOwnPropertyNames(error ?? {})) ?? "";
  return /\b(40001|40P01)\b/.test(text) || /deadlock detected/i.test(text);
}

/**
 * Runs `work` in one READ COMMITTED transaction. Correctness comes from explicit
 * row locks (see docs/ARCHITECTURE.md); the bounded retry with backoff only
 * covers conflicts PostgreSQL resolves by aborting one side.
 */
export async function inTransaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db().$transaction(work, {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        maxWait: 35_000,
        timeout: 25_000,
      });
    } catch (error) {
      if (attempt >= MAX_ATTEMPTS || !isTransientConflict(error)) throw error;
      const backoff = 50 * 2 ** (attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, backoff + Math.random() * backoff));
    }
  }
}
