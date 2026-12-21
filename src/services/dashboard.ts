import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { LeadQuery } from "@/lib/validation";
import { getServices } from "./catalog";
import type { DashboardData, LeadPage, ProviderSummary, SubscriptionState } from "@/types/api";

interface ProviderRow extends Omit<
  ProviderSummary,
  "periodEnd" | "subscriptionExpiresAt" | "remainingQuota"
> {
  periodEnd: Date;
  subscriptionExpiresAt: Date | null;
  subscriptionStatus: SubscriptionState;
}

/**
 * One query, so every number on a card comes from the same snapshot. A period
 * whose month has ended is shown as unused: it is replaced at the next allocation.
 */
export async function getProviders(): Promise<ProviderSummary[]> {
  const rows = await db().$queryRaw<ProviderRow[]>`
    SELECT p.id, p.name, p.is_active AS "isActive",
      (SELECT coalesce(json_agg(s.name ORDER BY s.id), '[]') FROM provider_service ps JOIN service s ON s.id = ps.service_id
        WHERE ps.provider_id = p.id) AS services,
      CASE WHEN q.period_end > now() THEN q.quota_limit ELSE p.monthly_quota END AS "quotaLimit",
      CASE WHEN q.period_end > now() THEN q.used_quota ELSE 0 END AS "usedQuota",
      CASE WHEN q.period_end > now() THEN q.period_end ELSE now() + interval '1 month' END AS "periodEnd",
      (SELECT count(*)::int FROM lead_assignment a WHERE a.provider_id = p.id) AS "totalLeads",
      CASE WHEN active.id IS NOT NULL THEN 'ACTIVE'
           WHEN latest.status IS NULL THEN 'NONE'
           WHEN latest.status = 'ACTIVE' THEN 'EXPIRED'
           ELSE latest.status::text END AS "subscriptionStatus",
      active.expires_at AS "subscriptionExpiresAt",
      EXISTS (SELECT 1 FROM payment y WHERE y.provider_id = p.id AND y.status = 'PENDING') AS "renewalPending",
      (SELECT coalesce(json_agg(r ORDER BY r."assignedAt" DESC, r."enquiryId"), '[]') FROM (
        SELECT e.id AS "enquiryId", e.customer_name AS "customerName", s.name AS "serviceName", a.assigned_at AS "assignedAt"
        FROM lead_assignment a JOIN enquiry e ON e.id = a.enquiry_id JOIN service s ON s.id = e.service_id
        WHERE a.provider_id = p.id ORDER BY a.assigned_at DESC, e.id LIMIT 3) r) AS "recentLeads"
    FROM provider p
    LEFT JOIN provider_quota_period q ON q.provider_id = p.id AND q.is_current
    LEFT JOIN subscription active ON active.provider_id = p.id AND active.status = 'ACTIVE' AND active.expires_at > now()
    LEFT JOIN LATERAL (SELECT status FROM subscription WHERE provider_id = p.id ORDER BY created_at DESC LIMIT 1) latest ON true
    ORDER BY p.id`;

  return rows.map((row) => ({
    ...row,
    remainingQuota: row.quotaLimit - row.usedQuota,
    periodEnd: row.periodEnd.toISOString(),
    subscriptionExpiresAt: row.subscriptionExpiresAt?.toISOString() ?? null,
    recentLeads: row.recentLeads.map((lead) => ({
      ...lead,
      assignedAt: new Date(lead.assignedAt).toISOString(),
    })),
  }));
}

export async function getDashboard(): Promise<DashboardData> {
  const [providers, services, [counts]] = await Promise.all([
    getProviders(),
    getServices(),
    db().$queryRaw<{ total: number; allocated: number; pending: number; assignments: number }[]>`
      SELECT count(*)::int AS total,
        (count(*) FILTER (WHERE allocation_status = 'ALLOCATED'))::int AS allocated,
        (count(*) FILTER (WHERE allocation_status = 'PENDING'))::int AS pending,
        (SELECT count(*)::int FROM lead_assignment) AS assignments
      FROM enquiry`,
  ]);
  const active = providers.filter((p) => p.isActive);
  return {
    generatedAt: new Date().toISOString(),
    overview: {
      totalEnquiries: counts.total,
      allocatedEnquiries: counts.allocated,
      pendingEnquiries: counts.pending,
      totalAssignments: counts.assignments,
      activeProviders: active.length,
      totalProviders: providers.length,
      availableQuota: active.reduce((sum, p) => sum + p.remainingQuota, 0),
    },
    services,
    providers,
  };
}

/** Filtering, sorting and paging all happen in PostgreSQL. */
export async function getLeads(query: LeadQuery): Promise<LeadPage> {
  const { status, search, serviceId, providerId, page, pageSize } = query;
  const where: Prisma.EnquiryWhereInput = { allocationStatus: status, serviceId };
  if (providerId) where.assignments = { some: { providerId } };
  if (search) {
    // Treat % and _ as ordinary characters rather than wildcards.
    const contains = search.replace(/[\\%_]/g, "\\$&");
    where.OR = [
      { customerName: { contains, mode: "insensitive" } },
      { city: { contains, mode: "insensitive" } },
    ];
    // Numbers are stored without spaces, so search the digits only.
    const digits = /^[+\d\s().-]+$/.test(search)
      ? search.replace(/\D/g, "").replace(/^0+/, "")
      : "";
    if (digits) where.OR.push({ mobileNumber: { contains: digits } });
  }

  const [total, rows] = await db().$transaction([
    db().enquiry.count({ where }),
    db().enquiry.findMany({
      where,
      orderBy: [
        status === "ALLOCATED" ? { allocatedAt: "desc" } : { createdAt: "desc" },
        { id: "desc" },
      ],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        service: { select: { name: true } },
        assignments: {
          select: { provider: { select: { id: true, name: true } } },
          orderBy: { providerId: "asc" },
        },
      },
    }),
  ]);

  return {
    items: rows.map((e) => ({
      id: e.id,
      customerName: e.customerName,
      mobileNumber: e.mobileNumber,
      city: e.city,
      serviceName: e.service.name,
      description: e.description,
      status: e.allocationStatus,
      pendingReason: e.pendingReason,
      receivedAt: (e.allocatedAt ?? e.createdAt).toISOString(),
      providers: e.assignments.map((a) => a.provider),
    })),
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}
