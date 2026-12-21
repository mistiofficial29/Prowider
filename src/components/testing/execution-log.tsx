import { CircleCheck, CircleX, Info } from "lucide-react";
import { Badge } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { formatTime } from "@/lib/api-client";
import type { ToolResult } from "@/types/api";

export interface LogEntry {
  id: string;
  at: string;
  title: string;
  result?: ToolResult;
  error?: string;
}

export function ExecutionLog({
  entries,
  running,
  onClear,
}: {
  entries: LogEntry[];
  running: boolean;
  onClear: () => void;
}) {
  return (
    <section
      aria-labelledby="log-heading"
      className="rounded-lg border border-line bg-white lg:sticky lg:top-4 lg:flex lg:max-h-[calc(100vh-2rem)] lg:flex-col"
    >
      <div className="flex min-h-14 items-center justify-between gap-3 border-b border-line px-5">
        <h2 id="log-heading" className="text-lg font-semibold text-navy">
          Results
        </h2>
        {entries.length > 0 && (
          <Button size="sm" variant="secondary" onClick={onClear}>
            Clear
          </Button>
        )}
      </div>
      <div aria-live="polite" className="lg:overflow-y-auto">
        {running && (
          <p className="border-b border-line px-5 py-4 text-sm text-muted">Running test&hellip;</p>
        )}
        {entries.length === 0 && !running && (
          <p className="px-5 py-8 text-sm text-muted">Run a test to see its result here.</p>
        )}
        <ol className="divide-y divide-line">
          {entries.map((entry, i) => (
            <li key={entry.id}>
              <Entry entry={entry} open={i === 0} />
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Entry({ entry: { title, at, result, error }, open }: { entry: LogEntry; open: boolean }) {
  const failed = Boolean(error) || result?.passed === false;
  const Icon = failed ? CircleX : result ? CircleCheck : Info;
  return (
    <details open={open} className="px-5 py-4">
      <summary className="flex items-start gap-3">
        <Icon
          className={`mt-0.5 size-5 shrink-0 ${failed ? "text-danger" : result ? "text-success" : "text-primary"}`}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{title}</span>
          <span className="block text-sm text-muted tabular-nums">
            {result ? `${failed ? "Failed" : "Passed"} in ${result.durationMs} ms, ` : ""}
            {formatTime(at)}
          </span>
        </span>
      </summary>
      {error && <p className="mt-3 text-sm text-danger-ink">{error}</p>}
      {result && <Details result={result} />}
    </details>
  );
}

function Details({ result }: { result: ToolResult }) {
  const statuses = new Map<number, number>();
  for (const r of result.responses) statuses.set(r.status, (statuses.get(r.status) ?? 0) + 1);
  return (
    <div className="mt-4 space-y-4 text-sm">
      <dl className="space-y-1">
        {result.summary.map((s, i) => (
          <div key={i} className="flex justify-between gap-4">
            <dt className="text-muted">{s.label}</dt>
            <dd className="text-right font-medium tabular-nums">{s.value}</dd>
          </div>
        ))}
      </dl>
      <ul className="space-y-2">
        {result.checks.map((c, i) => (
          <li key={i} className="flex gap-2">
            {c.passed ? (
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-label="Passed" />
            ) : (
              <CircleX className="mt-0.5 size-4 shrink-0 text-danger" aria-label="Failed" />
            )}
            <span className="min-w-0">
              {c.name}
              <span className="block break-words text-muted">{c.detail}</span>
            </span>
          </li>
        ))}
      </ul>
      {result.quotaChanges.length > 0 && (
        <div>
          <h3 className="font-medium">Quota changes</h3>
          <ul className="mt-1 space-y-1 text-muted tabular-nums">
            {result.quotaChanges.map((q) => (
              <li key={q.provider}>
                {q.provider}: {q.before}, now {q.after}
              </li>
            ))}
          </ul>
        </div>
      )}
      {result.responses.length > 0 && (
        <details>
          <summary className="font-medium text-primary">
            {result.responses.length} responses (
            {[...statuses].map(([status, n]) => `${n} with HTTP ${status || "error"}`).join(", ")})
          </summary>
          <ol className="mt-2 space-y-2">
            {result.responses.map((r, i) => (
              <li key={i} className="flex gap-2">
                <Badge
                  tone={
                    r.status >= 200 && r.status < 300
                      ? "success"
                      : r.status >= 500 || r.status === 0
                        ? "danger"
                        : "warning"
                  }
                >
                  {r.status || "Error"}
                </Badge>
                <span className="min-w-0 text-muted">
                  {r.label}, {r.ms} ms. {r.summary}
                </span>
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
