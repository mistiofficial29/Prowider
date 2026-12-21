"use client";

import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useState } from "react";
import { Badge, ErrorNotice, Skeleton } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { controlClass } from "@/components/ui/field";
import { useDebounced, useLeads, type LeadFilters } from "@/hooks/use-dashboard";
import { formatDateTime, isNew } from "@/lib/api-client";
import { formatMobile, PAGE_SIZES } from "@/lib/validation";
import type { Lead, ProviderSummary } from "@/types/api";

interface Props {
  services: { id: number; name: string }[];
  providers: ProviderSummary[];
  providerId: string;
  onProviderChange: (id: string) => void;
}

export function LeadsTable({ services, providers, providerId, onProviderChange }: Props) {
  const [status, setStatus] = useState<LeadFilters["status"]>("ALLOCATED");
  const [searchText, setSearchText] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [pageSize, setPageSize] = useState(10);
  const [paging, setPaging] = useState({ page: 1, key: "" });
  const search = useDebounced(searchText.trim());

  // The page number belongs to one set of filters; changing any goes back to 1.
  const provider = status === "ALLOCATED" ? providerId : "";
  const key = [status, search, serviceId, provider, pageSize].join("|");
  const page = paging.key === key ? paging.page : 1;
  const goTo = (next: number) => setPaging({ page: next, key });

  const { data, isError, refetch, isPlaceholderData, dataUpdatedAt } = useLeads({
    status,
    search,
    serviceId,
    providerId: provider,
    page,
    pageSize,
  });
  const pending = status === "PENDING";
  const filtered = Boolean(search || serviceId || provider);
  const providerName = providers.find((p) => String(p.id) === provider)?.name;
  const first = data && data.total > 0 ? (data.page - 1) * data.pageSize + 1 : 0;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 id="leads-heading" className="text-xl font-semibold text-navy">
          {pending
            ? "Leads waiting for providers"
            : providerName
              ? `Leads received by ${providerName}`
              : "Received leads"}
        </h2>
        <div
          role="group"
          aria-label="Lead status"
          className="flex rounded-md border border-field/60 bg-white p-0.5 text-sm font-medium"
        >
          {(["ALLOCATED", "PENDING"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={status === value}
              onClick={() => setStatus(value)}
              className={`min-h-9 rounded px-4 ${status === value ? "bg-navy text-white" : "text-muted hover:text-ink"}`}
            >
              {value === "ALLOCATED" ? "Received" : "Pending"}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_12rem_12rem]">
        <div className="relative sm:col-span-2 lg:col-span-1">
          <Search
            className="pointer-events-none absolute top-3 left-3 size-5 text-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Search leads"
            placeholder="Search by name, mobile number or city"
            value={searchText}
            maxLength={100}
            onChange={(e) => setSearchText(e.target.value)}
            className={`${controlClass} h-11 pl-10`}
          />
        </div>
        <select
          aria-label="Filter by service"
          value={serviceId}
          onChange={(e) => setServiceId(e.target.value)}
          className={`${controlClass} h-11`}
        >
          <option value="">All services</option>
          {services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by provider"
          value={provider}
          disabled={pending}
          onChange={(e) => onProviderChange(e.target.value)}
          className={`${controlClass} h-11`}
        >
          <option value="">All providers</option>
          {providers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      {isError && (
        <div className="mb-4">
          <ErrorNotice onRetry={() => refetch()}>
            {data
              ? "The latest update failed, so this list may be out of date."
              : "Leads could not be loaded."}
          </ErrorNotice>
        </div>
      )}

      {!data && !isError && (
        <div role="status" aria-label="Loading leads" className="space-y-2">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
      )}

      {data?.total === 0 && (
        <div className="rounded-lg border border-line bg-white px-6 py-12 text-center">
          <p className="font-medium">
            {filtered
              ? "No leads match these filters"
              : pending
                ? "No leads are waiting"
                : "No leads received yet"}
          </p>
          <p className="mt-1 text-sm text-muted">
            {filtered
              ? "Change the search or filters to see more."
              : pending
                ? "Leads appear here when a required provider is unavailable."
                : "New leads appear here as soon as a customer sends an enquiry."}
          </p>
        </div>
      )}

      {data && data.total > 0 && (
        <div
          className={`overflow-hidden rounded-lg border border-line bg-white ${isPlaceholderData ? "opacity-60" : ""}`}
        >
          <div
            className="relative overflow-x-auto"
            tabIndex={0}
            role="region"
            aria-label="Leads table"
          >
            <table className="w-full min-w-[60rem] text-left text-sm">
              <thead className="border-b border-line bg-canvas text-muted">
                <tr>
                  {[
                    "Customer",
                    "Mobile number",
                    "City",
                    "Service",
                    "Requirement",
                    pending ? "Reason" : "Providers",
                    pending ? "Submitted" : "Received",
                  ].map((h) => (
                    <th key={h} scope="col" className="px-4 py-3 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.items.map((lead) => (
                  <LeadRow
                    key={lead.id}
                    lead={lead}
                    fresh={isNew(lead.receivedAt, dataUpdatedAt)}
                  />
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm text-muted">
            <label className="flex items-center gap-2">
              Rows per page
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="h-9 rounded-md border border-field bg-white px-2 text-ink"
              >
                {PAGE_SIZES.map((size) => (
                  <option key={size}>{size}</option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-3">
              <p className="tabular-nums">
                {data.items.length > 0
                  ? `${first} to ${first + data.items.length - 1} of ${data.total}`
                  : `0 of ${data.total}`}
              </p>
              <Button
                size="sm"
                variant="secondary"
                disabled={page <= 1}
                onClick={() => goTo(Math.min(page - 1, data.totalPages))}
                aria-label="Previous page"
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={page >= data.totalPages}
                onClick={() => goTo(page + 1)}
                aria-label="Next page"
              >
                <ChevronRight className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function LeadRow({ lead, fresh }: { lead: Lead; fresh: boolean }) {
  return (
    <tr className={`align-top ${fresh ? "just-arrived" : ""}`}>
      <td className="px-4 py-3 font-medium">{lead.customerName}</td>
      <td className="px-4 py-3 whitespace-nowrap tabular-nums">
        {formatMobile(lead.mobileNumber)}
      </td>
      <td className="px-4 py-3">{lead.city}</td>
      <td className="px-4 py-3 whitespace-nowrap">{lead.serviceName}</td>
      <td className="max-w-xs px-4 py-3 break-words whitespace-pre-line">{lead.description}</td>
      <td className="px-4 py-3">
        {lead.status === "PENDING" ? (
          <span className="text-warning-ink">{lead.pendingReason}</span>
        ) : (
          <span className="flex flex-wrap gap-1">
            {lead.providers.map((p) => (
              <Badge key={p.id} tone="info">
                {p.name}
              </Badge>
            ))}
          </span>
        )}
      </td>
      <td className="px-4 py-3 whitespace-nowrap tabular-nums">
        {formatDateTime(lead.receivedAt)}
      </td>
    </tr>
  );
}
