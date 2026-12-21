"use client";

import { Badge, type Tone } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { QuotaSlots } from "@/components/ui/quota-slots";
import { useSubscribe } from "@/hooks/use-dashboard";
import { formatDate, formatTime, isNew } from "@/lib/api-client";
import type { ProviderSummary, SubscriptionState } from "@/types/api";

const SUBSCRIPTION: Record<SubscriptionState, { label: string; tone: Tone }> = {
  NONE: { label: "None", tone: "neutral" },
  PENDING: { label: "Pending payment", tone: "warning" },
  ACTIVE: { label: "Active", tone: "success" },
  EXPIRED: { label: "Expired", tone: "neutral" },
  FAILED: { label: "Payment failed", tone: "danger" },
};

interface Props {
  provider: ProviderSummary;
  refreshedAt: number;
  onShowLeads: () => void;
}

export function ProviderCard({ provider: p, refreshedAt, onShowLeads }: Props) {
  const subscribe = useSubscribe();
  const subscription = SUBSCRIPTION[p.subscriptionStatus];
  const exhausted = p.remainingQuota === 0;

  return (
    <article
      aria-label={p.name}
      className={`flex flex-col rounded-lg border bg-white p-5 ${exhausted ? "border-danger" : "border-line"}`}
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-lg font-semibold text-navy">{p.name}</h3>
        <Badge tone={p.isActive ? "success" : "neutral"}>
          {p.isActive ? "Active" : "Inactive"}
        </Badge>
      </div>
      <p className="text-sm text-muted">{p.services.join(", ")}</p>

      <div className="mt-5">
        <p className="mb-2 flex items-baseline justify-between gap-2">
          <span className={`text-sm font-medium ${exhausted ? "text-danger-ink" : ""}`}>
            {exhausted ? (
              "Quota used up"
            ) : (
              <>
                <span className="tabular-nums">{p.remainingQuota}</span>{" "}
                {p.remainingQuota === 1 ? "lead" : "leads"} left
              </>
            )}
          </span>
          <span className="text-sm text-muted tabular-nums">
            {p.usedQuota} of {p.quotaLimit} used
          </span>
        </p>
        <QuotaSlots used={p.usedQuota} limit={p.quotaLimit} label={`${p.name} monthly quota`} />
      </div>

      <dl className="mt-5 space-y-2 text-sm">
        <Row label="Monthly quota">{p.quotaLimit}</Row>
        <Row label="Total leads received">{p.totalLeads}</Row>
        <Row label="Quota period ends">{formatDate(p.periodEnd)}</Row>
        <Row label="Subscription">
          <Badge tone={subscription.tone}>{subscription.label}</Badge>
        </Row>
      </dl>

      <div className="mt-5 flex-1 border-t border-line pt-4">
        <h4 className="text-sm font-medium">Latest leads</h4>
        {p.recentLeads.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No leads yet.</p>
        ) : (
          <ul className="mt-2 space-y-1.5 text-sm">
            {p.recentLeads.map((lead) => (
              <li
                key={lead.enquiryId}
                className={`flex justify-between gap-3 rounded ${isNew(lead.assignedAt, refreshedAt) ? "just-arrived" : ""}`}
              >
                <span className="truncate">{lead.customerName}</span>
                <span className="shrink-0 text-muted tabular-nums">
                  {lead.serviceName}, {formatTime(lead.assignedAt).slice(0, 5)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button
          size="sm"
          variant="secondary"
          onClick={onShowLeads}
          aria-label={`View leads for ${p.name}`}
        >
          View leads
        </Button>
        <Button
          size="sm"
          variant="secondary"
          loading={subscribe.isPending}
          disabled={p.renewalPending}
          onClick={() => {
            if (window.confirm(`Create a pending subscription for ${p.name}?`))
              subscribe.mutate(p.id);
          }}
          aria-label={`${p.renewalPending ? "Payment pending" : "Subscribe"} for ${p.name}`}
        >
          {p.renewalPending ? "Payment due" : "Subscribe"}
        </Button>
      </div>
      {subscribe.isSuccess && (
        <p role="status" className="mt-2 text-sm text-success">
          Payment request created. Awaiting verified payment.
        </p>
      )}
      {subscribe.isError && (
        <p role="alert" className="mt-2 text-sm text-danger-ink">
          {subscribe.error.message}
        </p>
      )}
    </article>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className="font-medium tabular-nums">{children}</dd>
    </div>
  );
}
