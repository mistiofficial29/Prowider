import type { ReactNode } from "react";
import { Badge, type Tone } from "@/components/ui/feedback";
import { QuotaSlots } from "@/components/ui/quota-slots";
import { formatDateTime } from "@/lib/api-client";
import type { ProviderSummary, ToolState } from "@/types/api";

const NOTIFICATION_TONE: Record<string, Tone> = {
  SENT: "success",
  FAILED: "danger",
  PROCESSING: "info",
  PENDING: "warning",
};
const words = (constant: string) =>
  constant.charAt(0) + constant.slice(1).toLowerCase().replaceAll("_", " ");

/** Live database state, so results can be checked without another tool. */
export function StatePanels({
  providers,
  state,
}: {
  providers: ProviderSummary[];
  state: ToolState;
}) {
  const counts = state.notificationCounts;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Panel title="Provider quotas">
        <ul className="space-y-3 px-5 pb-5">
          {providers.map((p) => (
            <li
              key={p.id}
              className="grid grid-cols-[6.5rem_1fr_5.5rem] items-center gap-3 text-sm"
            >
              <span className={p.isActive ? "font-medium" : "text-muted"}>
                {p.name}
                {!p.isActive && <span className="block text-xs">Inactive</span>}
              </span>
              <QuotaSlots used={p.usedQuota} limit={p.quotaLimit} label={`${p.name} quota`} />
              <span className="text-right text-muted tabular-nums">{p.remainingQuota} left</span>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel
        title="Pending leads"
        note={
          state.pendingTotal > state.pending.length
            ? `Oldest ${state.pending.length} of ${state.pendingTotal}`
            : `${state.pendingTotal} waiting`
        }
      >
        <Rows empty="No leads are waiting.">
          {state.pending.map((p) => (
            <Row key={p.id} time={p.createdAt} title={p.serviceName} detail={p.reason} />
          ))}
        </Rows>
      </Panel>

      <Panel
        title="Notifications"
        note={`${counts.SENT} sent (simulated), ${counts.FAILED} failed, ${counts.PENDING + counts.PROCESSING} waiting`}
      >
        <Rows empty="No notifications yet.">
          {state.notifications.map((n) => (
            <Row
              key={n.id}
              time={n.updatedAt}
              title={n.providerName}
              badge={<Badge tone={NOTIFICATION_TONE[n.status]}>{words(n.status)}</Badge>}
              detail={[
                `${n.attempts} ${n.attempts === 1 ? "attempt" : "attempts"}`,
                n.lastError,
                n.nextRetryAt && `Next retry ${formatDateTime(n.nextRetryAt)}`,
              ]
                .filter(Boolean)
                .join(". ")}
            />
          ))}
        </Rows>
      </Panel>

      <Panel title="Payment events">
        <Rows empty="No payment events yet.">
          {state.paymentEvents.map((e) => (
            <Row
              key={e.id}
              time={e.createdAt}
              title={`${e.providerName}, ${e.eventType}`}
              badge={
                <Badge tone={e.status === "PROCESSED" ? "success" : "neutral"}>
                  {words(e.status)}
                </Badge>
              }
              detail={e.outcome}
            />
          ))}
        </Rows>
      </Panel>

      <Panel title="Audit log" wide>
        <Rows empty="Nothing recorded yet.">
          {state.audit.map((a) => (
            <Row
              key={a.id}
              time={a.createdAt}
              title={words(a.action)}
              detail={a.entity.charAt(0).toUpperCase() + a.entity.slice(1)}
            />
          ))}
        </Rows>
      </Panel>
    </div>
  );
}

function Panel({
  title,
  note,
  wide,
  children,
}: {
  title: string;
  note?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      className={`min-w-0 rounded-lg border border-line bg-white ${wide ? "lg:col-span-2" : ""}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-5 pb-3">
        <h2 className="text-lg font-semibold text-navy">{title}</h2>
        {note && <p className="text-sm text-muted">{note}</p>}
      </div>
      {children}
    </section>
  );
}

function Rows({ empty, children }: { empty: string; children: ReactNode[] }) {
  if (children.length === 0) return <p className="px-5 pb-5 text-sm text-muted">{empty}</p>;
  return (
    <ul
      tabIndex={0}
      aria-label="Entries"
      className="max-h-80 divide-y divide-line overflow-y-auto border-t border-line"
    >
      {children}
    </ul>
  );
}

function Row({
  time,
  title,
  badge,
  detail,
}: {
  time: string;
  title: string;
  badge?: ReactNode;
  detail: string;
}) {
  return (
    <li className="px-5 py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span className="flex items-center gap-2 font-medium">
          {title} {badge}
        </span>
        <span className="text-muted tabular-nums">{formatDateTime(time)}</span>
      </div>
      <p className="mt-0.5 break-words text-muted">{detail}</p>
    </li>
  );
}
