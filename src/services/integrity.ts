import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { IntegrityCheck } from "@/types/api";

/** Each query returns the rows that break the rule, so zero rows is a pass. */
const CHECKS: [name: string, violations: Prisma.Sql][] = [
  [
    "No duplicate enquiries for the same mobile number and service",
    Prisma.sql`SELECT 1 FROM enquiry GROUP BY mobile_number, service_id HAVING count(*) > 1`,
  ],
  [
    "No provider assigned the same enquiry twice",
    Prisma.sql`SELECT 1 FROM lead_assignment GROUP BY enquiry_id, provider_id HAVING count(*) > 1`,
  ],
  ["No negative quota usage", Prisma.sql`SELECT 1 FROM provider_quota_period WHERE used_quota < 0`],
  [
    "No quota period above its limit",
    Prisma.sql`SELECT 1 FROM provider_quota_period WHERE used_quota > quota_limit`,
  ],
  [
    "Quota usage equals the number of assignments in each period",
    Prisma.sql`SELECT 1 FROM provider_quota_period q
      WHERE q.used_quota <> (SELECT count(*) FROM lead_assignment a WHERE a.quota_period_id = q.id)`,
  ],
  [
    "Every allocated enquiry has exactly three providers",
    Prisma.sql`SELECT 1 FROM enquiry e WHERE e.allocation_status = 'ALLOCATED'
      AND (SELECT count(*) FROM lead_assignment a WHERE a.enquiry_id = e.id) <> 3`,
  ],
  [
    "Every pending enquiry has no assignments and a recorded reason",
    Prisma.sql`SELECT 1 FROM enquiry e WHERE e.allocation_status = 'PENDING'
      AND (e.pending_reason IS NULL OR EXISTS (SELECT 1 FROM lead_assignment a WHERE a.enquiry_id = e.id))`,
  ],
  [
    "Every allocated enquiry includes its mandatory providers",
    Prisma.sql`SELECT 1 FROM enquiry e JOIN allocation_rule r ON r.service_id = e.service_id AND r.is_mandatory
      WHERE e.allocation_status = 'ALLOCATED'
      AND NOT EXISTS (SELECT 1 FROM lead_assignment a WHERE a.enquiry_id = e.id AND a.provider_id = r.provider_id)`,
  ],
  [
    "Every provider has exactly one current quota period",
    Prisma.sql`SELECT 1 FROM provider p
      WHERE (SELECT count(*) FROM provider_quota_period q WHERE q.provider_id = p.id AND q.is_current) <> 1`,
  ],
  [
    "Every assignment has a notification record",
    Prisma.sql`SELECT 1 FROM lead_assignment a WHERE NOT EXISTS (SELECT 1 FROM notification n WHERE n.lead_assignment_id = a.id)`,
  ],
];

export async function runIntegrityChecks(): Promise<IntegrityCheck[]> {
  const counts = await db().$queryRaw<{ position: number; violations: number }[]>(
    Prisma.join(
      CHECKS.map(
        ([, sql], position) =>
          Prisma.sql`SELECT ${position}::int AS position, count(*)::int AS violations FROM (${sql}) v`,
      ),
      " UNION ALL ",
    ),
  );
  const byPosition = new Map(counts.map((c) => [c.position, c.violations]));
  return CHECKS.map(([name], position) => {
    const violations = byPosition.get(position) ?? -1;
    return { name, violations, passed: violations === 0 };
  });
}
