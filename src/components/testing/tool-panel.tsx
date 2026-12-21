"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState, type ReactNode } from "react";
import { Toast, type ToastMessage } from "@/components/ui/toast";
import { SignOut } from "@/components/ui/sign-out";
import { Button } from "@/components/ui/button";
import { controlClass, Field } from "@/components/ui/field";
import { ErrorNotice } from "@/components/ui/feedback";
import { api } from "@/lib/api-client";
import type { ProviderSummary, ToolResult, ToolState } from "@/types/api";
import { ExecutionLog, type LogEntry } from "./execution-log";
import { StatePanels } from "./state-panels";

interface Tool {
  id: string;
  label: string;
  description: string;
  method?: string;
  path: string;
  body?: unknown;
}

const BASE = "/api/test-tools";

export function ToolPanel({ services }: { services: { id: number; name: string }[] }) {
  const client = useQueryClient();
  const [service, setService] = useState("1");
  const [providerId, setProviderId] = useState("1");
  const [running, setRunning] = useState<string | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const dismissToast = useCallback(() => setToast(null), []);

  const providers = useQuery({
    queryKey: ["tool-providers"],
    queryFn: async () => (await api<ProviderSummary[]>("/api/providers")).data,
    refetchInterval: 3000,
  });
  const state = useQuery({
    queryKey: ["tool-state"],
    queryFn: async () => (await api<ToolState>(`${BASE}/state`)).data,
    refetchInterval: 3000,
  });

  const provider = Number(providerId);
  const selected = providers.data?.find((p) => p.id === provider);
  const leadService = service === "mixed" ? "mixed" : Number(service);
  const oneService = service === "mixed" ? 1 : Number(service);

  async function run(tool: Tool) {
    if (
      (tool.id === "toggle" || tool.id === "renew-all") &&
      !window.confirm(
        `Run "${tool.label}"? This changes provider records in the evaluation database.`,
      )
    )
      return;
    setRunning(tool.id);
    const add = (entry: Omit<LogEntry, "id" | "at">) =>
      setLog((all) =>
        [{ id: crypto.randomUUID(), at: new Date().toISOString(), ...entry }, ...all].slice(0, 30),
      );
    try {
      const { data, message } = await api<ToolResult>(
        `${BASE}/${tool.path}`,
        tool.method ?? "POST",
        tool.body,
      );
      if (data && "checks" in data) {
        add({ title: data.title, result: data });
        setToast({
          text: `${data.title}: ${data.passed ? "checks passed" : "checks failed. See results."}`,
          error: !data.passed,
        });
      } else {
        add({ title: message });
        setToast({ text: message });
      }
    } catch (error) {
      setToast({
        text: error instanceof Error ? error.message : "The test could not run",
        error: true,
      });
      add({
        title: tool.label,
        error: error instanceof Error ? error.message : "The test could not run",
      });
    } finally {
      setRunning(null);
      void client.invalidateQueries({ queryKey: ["tool-providers"] });
      void client.invalidateQueries({ queryKey: ["tool-state"] });
    }
  }

  const payment = (scenario: string, label: string, description: string): Tool => ({
    id: scenario,
    label,
    description,
    path: "payments",
    body: { scenario, providerId: provider },
  });
  const rows = (tools: Tool[]) =>
    tools.map((tool) => (
      <li
        key={tool.id}
        className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-3.5"
      >
        <p className="min-w-0 flex-1 basis-60 text-sm text-muted">{tool.description}</p>
        <Button
          size="sm"
          variant="secondary"
          className="w-full sm:w-60"
          loading={running === tool.id}
          disabled={running !== null}
          onClick={() => run(tool)}
        >
          {tool.label}
        </Button>
      </li>
    ));

  return (
    <div className="space-y-8">
      <Toast message={toast} onDismiss={dismissToast} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-navy">Test tools</h1>
          <p className="mt-2 max-w-prose text-muted">
            Each test calls the real API and checks the database afterwards. When quotas run out,
            pay for all providers to refill them.
          </p>
        </div>
        <SignOut />
      </div>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <div className="space-y-6">
          <Section
            title="Lead generation"
            control={
              <Field id="tool-service" label="Service">
                {(aria) => (
                  <select
                    {...aria}
                    value={service}
                    onChange={(e) => setService(e.target.value)}
                    className={`${controlClass} h-10`}
                  >
                    {services.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                    <option value="mixed">All services in turn</option>
                  </select>
                )}
              </Field>
            }
          >
            {rows([
              {
                id: "lead-1",
                label: "Generate 1 lead",
                description: "Sends one enquiry with made-up customer details.",
                path: "leads",
                body: { count: 1, service: leadService },
              },
              {
                id: "different",
                label: "Same mobile, 3 services",
                description:
                  "One mobile number may ask for each service once, so all three are accepted.",
                path: "duplicates",
                body: { mode: "different-services" },
              },
            ])}
          </Section>

          <Section
            title="Concurrency testing"
            note={`Uses the service chosen above. Requests overlap; they are not sent one by one.`}
          >
            {rows([
              {
                id: "lead-10",
                label: "Generate 10 leads at once",
                description: "Ten different customers in the same moment.",
                path: "leads",
                body: { count: 10, service: leadService },
              },
              {
                id: "lead-20",
                label: "Generate 20 leads at once",
                description:
                  "Leads beyond a required provider's quota become pending. That is correct.",
                path: "leads",
                body: { count: 20, service: leadService },
              },
              {
                id: "same",
                label: "Submit 5 duplicates at once",
                description: "Five identical enquiries: one is accepted and four are rejected.",
                path: "duplicates",
                body: { mode: "same-service", serviceId: oneService },
              },
            ])}
          </Section>

          <Section
            title="Payment simulation"
            control={
              <ProviderSelect
                providers={providers.data ?? []}
                value={providerId}
                onChange={setProviderId}
              />
            }
            note="Webhooks are signed on the server and sent to the real endpoint."
          >
            {rows([
              payment(
                "success",
                "Successful payment",
                "Activates the subscription and resets the quota to 10.",
              ),
              payment(
                "failed",
                "Failed payment",
                "Records the failure. Subscription and quota stay as they were.",
              ),
              payment(
                "duplicate",
                "Duplicate webhook",
                "Repeats the event, then sends a new event for the same payment. One reset only.",
              ),
              payment(
                "concurrent-duplicate",
                "10 webhooks at once",
                "Ten identical deliveries in the same moment. One reset only.",
              ),
              payment(
                "invalid-signature",
                "Invalid signatures",
                "Wrong secret, no signature, changed body and expired time. All rejected.",
              ),
              payment(
                "renew-all",
                "Pay for all providers",
                "A successful payment for all eight, which refills every quota.",
              ),
            ])}
          </Section>

          <Section title="Provider management" note="Uses the provider chosen above.">
            {rows([
              {
                id: "toggle",
                label:
                  selected?.isActive === false
                    ? `Activate ${selected.name}`
                    : `Deactivate ${selected?.name ?? "provider"}`,
                description:
                  "An inactive provider receives no new leads. If it is a required provider, leads wait.",
                method: "PATCH",
                path: "providers",
                body: { providerId: provider, isActive: selected?.isActive === false },
              },
            ])}
          </Section>

          <Section title="Error recovery">
            {rows([
              {
                id: "notify-fail",
                label: "Fail notifications",
                description:
                  "Allocates a lead whose emails fail once. The lead and its providers are kept.",
                path: "notifications",
                body: { serviceId: oneService },
              },
              {
                id: "notify-retry",
                label: "Retry notifications",
                description: "Sends failed emails again without new assignments or quota use.",
                method: "PUT",
                path: "notifications",
              },
              {
                id: "pending-retry",
                label: "Retry pending leads",
                description: "Tries waiting leads again, oldest first, under the same rules.",
                path: "pending",
              },
            ])}
          </Section>

          <Section title="Database integrity">
            {rows([
              {
                id: "integrity",
                label: "Run integrity checks",
                description:
                  "Looks for duplicates, partial allocations and quota errors in all stored data.",
                method: "GET",
                path: "integrity",
              },
            ])}
          </Section>
        </div>

        <ExecutionLog entries={log} running={running !== null} onClear={() => setLog([])} />
      </div>

      {(providers.isError || state.isError) && (
        <ErrorNotice
          onRetry={() => {
            void providers.refetch();
            void state.refetch();
          }}
        >
          The current state could not be loaded.
        </ErrorNotice>
      )}
      {providers.data && state.data && (
        <StatePanels providers={providers.data} state={state.data} />
      )}
    </div>
  );
}

function Section({
  title,
  note,
  control,
  children,
}: {
  title: string;
  note?: string;
  control?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-lg border border-line bg-white px-5 pt-5 pb-2">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-3">
        <div>
          <h2 className="text-lg font-semibold text-navy">{title}</h2>
          {note && <p className="mt-0.5 text-sm text-muted">{note}</p>}
        </div>
        {control && <div className="w-full sm:w-60">{control}</div>}
      </div>
      <ul className="divide-y divide-line border-t border-line">{children}</ul>
    </section>
  );
}

function ProviderSelect({
  providers,
  value,
  onChange,
}: {
  providers: ProviderSummary[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <Field id="tool-provider" label="Provider">
      {(aria) => (
        <select
          {...aria}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={`${controlClass} h-10`}
        >
          {providers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}
