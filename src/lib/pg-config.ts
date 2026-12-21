import type { PoolConfig } from "pg";

/**
 * Builds the pg connection settings from a connection string.
 *
 * Remote databases always use TLS. Supabase signs its certificates with its own
 * CA, so set DATABASE_CA_CERT (PEM text) to verify the server certificate. Without
 * it the connection is still encrypted, but the certificate is not verified.
 */
export function pgConfig(connectionString: string, max = 5): PoolConfig {
  const url = new URL(connectionString);
  const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  // These parameters would override the explicit `ssl` option or confuse pg.
  for (const param of ["sslmode", "pgbouncer", "connection_limit"]) url.searchParams.delete(param);

  const ca = process.env.DATABASE_CA_CERT?.replace(/\\n/g, "\n");
  return {
    connectionString: url.toString(),
    max,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 15_000,
    ssl: isLocal ? undefined : ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: false },
  };
}
