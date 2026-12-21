/** A quota is a small whole number of leads, so show each one as a slot. */
export function QuotaSlots({ used, limit, label }: { used: number; limit: number; label: string }) {
  const full = used >= limit;
  const colour = full ? "bg-danger" : limit - used <= 2 ? "bg-warning" : "bg-primary";
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={limit}
      aria-valuenow={used}
      aria-valuetext={`${used} of ${limit} leads used`}
      className="flex gap-1"
    >
      {Array.from({ length: limit }, (_, i) => (
        <span key={i} className={`h-3 flex-1 rounded-[2px] ${i < used ? colour : "bg-line"}`} />
      ))}
    </div>
  );
}
