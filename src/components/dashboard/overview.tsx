import type { DashboardData } from "@/types/api";

export function Overview({ data }: { data: DashboardData["overview"] }) {
  const items = [
    { label: "Total enquiries", value: data.totalEnquiries, note: "Submitted by customers" },
    { label: "Allocated", value: data.allocatedEnquiries, note: "Sent to three providers" },
    {
      label: "Pending",
      value: data.pendingEnquiries,
      note: "Waiting for a provider",
      alert: data.pendingEnquiries > 0,
    },
    {
      label: "Provider assignments",
      value: data.totalAssignments,
      note: "Three per allocated enquiry",
    },
    { label: "Active providers", value: data.activeProviders, note: `Of ${data.totalProviders}` },
    { label: "Available quota", value: data.availableQuota, note: "Across active providers" },
  ];
  return (
    <section aria-label="Overview">
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line md:grid-cols-3 xl:grid-cols-6">
        {items.map(({ label, value, note, alert }) => (
          <div key={label} className="flex flex-col bg-white p-4 sm:p-5">
            <dt className="text-sm font-medium">{label}</dt>
            <dd
              className={`mt-1 text-3xl font-semibold tracking-tight tabular-nums ${alert ? "text-warning-ink" : "text-navy"}`}
            >
              {value}
            </dd>
            <dd className="mt-1 text-sm text-muted">{note}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
