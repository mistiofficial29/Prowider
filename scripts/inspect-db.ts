import "dotenv/config";
import { Client } from "pg";
import { pgConfig } from "../src/lib/pg-config";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL in .env.");

const client = new Client(pgConfig(url));
await client.connect();
try {
  // Read-only summary: do not display customer names, phone numbers or credentials.
  const summary = await client.query(`
    SELECT
      (SELECT count(*)::int FROM service) AS services,
      (SELECT count(*)::int FROM provider) AS providers,
      (SELECT count(*)::int FROM enquiry WHERE allocation_status = 'ALLOCATED') AS allocated,
      (SELECT count(*)::int FROM enquiry WHERE allocation_status = 'PENDING') AS pending,
      (SELECT count(*)::int FROM lead_assignment) AS assignments,
      (SELECT coalesce(sum(used_quota), 0)::int FROM provider_quota_period) AS quota_used,
      (SELECT count(*)::int FROM provider_quota_period WHERE used_quota > quota_limit) AS over_quota,
      (SELECT count(*)::int FROM notification) AS notifications,
      (SELECT count(*)::int FROM payment_event) AS payment_events
  `);
  console.table(summary.rows);
  const quotas = await client.query(`
    SELECT p.name, p.is_active, q.used_quota, q.quota_limit
    FROM provider p JOIN provider_quota_period q ON p.id = q.provider_id AND q.is_current
    ORDER BY p.id
  `);
  console.table(quotas.rows);
} finally {
  await client.end();
}
