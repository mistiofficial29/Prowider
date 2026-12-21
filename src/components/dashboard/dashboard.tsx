"use client";

import { SignOut } from "@/components/ui/sign-out";
import { useRef, useState } from "react";
import { ErrorNotice, Skeleton } from "@/components/ui/feedback";
import { useDashboard } from "@/hooks/use-dashboard";
import { formatTime } from "@/lib/api-client";
import { LeadsTable } from "./leads-table";
import { Overview } from "./overview";
import { ProviderCard } from "./provider-card";

export function Dashboard() {
  const { data, isError, refetch, dataUpdatedAt } = useDashboard();
  const [providerId, setProviderId] = useState("");
  const leadsRef = useRef<HTMLElement>(null);

  function showLeads(id: number) {
    setProviderId(String(id));
    leadsRef.current?.scrollIntoView({ block: "start" });
    leadsRef.current?.focus({ preventScroll: true });
  }

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-navy">Provider dashboard</h1>
          <p className="mt-2 text-muted">All eight providers and the leads they have received.</p>
        </div>
        <SignOut />
        {dataUpdatedAt > 0 && (
          <p className="flex items-center gap-2 text-sm text-muted tabular-nums">
            <span
              className={`size-2 rounded-full ${isError ? "bg-danger" : "bg-success"}`}
              aria-hidden="true"
            />
            {isError ? "Not updating since" : "Updates automatically, last at"}{" "}
            {formatTime(dataUpdatedAt)}
          </p>
        )}
      </div>

      {isError && (
        <ErrorNotice onRetry={() => refetch()}>
          {data
            ? "The latest update failed, so these figures may be out of date."
            : "The dashboard could not be loaded."}
        </ErrorNotice>
      )}

      {data ? (
        <>
          <Overview data={data.overview} />
          <section aria-labelledby="providers-heading">
            <h2 id="providers-heading" className="mb-4 text-xl font-semibold text-navy">
              Providers
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {data.providers.map((provider) => (
                <ProviderCard
                  key={provider.id}
                  provider={provider}
                  refreshedAt={dataUpdatedAt}
                  onShowLeads={() => showLeads(provider.id)}
                />
              ))}
            </div>
          </section>
        </>
      ) : (
        !isError && (
          <div role="status" aria-label="Loading dashboard" className="space-y-10">
            <Skeleton className="h-24" />
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 8 }, (_, i) => (
                <Skeleton key={i} className="h-80" />
              ))}
            </div>
          </div>
        )
      )}

      <section
        ref={leadsRef}
        tabIndex={-1}
        aria-labelledby="leads-heading"
        className="scroll-mt-4 outline-none"
      >
        <LeadsTable
          services={data?.services ?? []}
          providers={data?.providers ?? []}
          providerId={providerId}
          onProviderChange={setProviderId}
        />
      </section>
    </div>
  );
}
