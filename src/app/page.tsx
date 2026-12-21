import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { describeError, log } from "@/lib/log";
import { getRules } from "@/services/catalog";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const rules = await getRules().catch((error) => {
    log("error", "home_rules_unavailable", describeError(error));
    return null;
  });

  return (
    <div className="grid items-start gap-12 py-4 lg:grid-cols-[5fr_6fr] lg:gap-16 lg:py-12">
      <div>
        <h1 className="text-4xl leading-[1.1] font-semibold tracking-tight text-navy sm:text-5xl">
          Every enquiry goes to three providers.
        </h1>
        <p className="mt-5 max-w-prose text-lg text-muted">
          Prowider takes a customer&rsquo;s request and shares it at once with three providers who
          offer that service. Each provider receives up to ten leads a month.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/request-service" className={buttonClass("primary")}>
            Request Service
          </Link>
          <Link href="/dashboard" className={buttonClass("secondary")}>
            View Dashboard
          </Link>
        </div>
      </div>

      {rules && (
        <section
          aria-labelledby="rules"
          className="rounded-lg border border-line bg-white p-5 sm:p-7"
        >
          <h2 id="rules" className="text-lg font-semibold text-navy">
            Who receives each lead
          </h2>
          <table className="mt-5 w-full table-fixed text-center text-sm">
            <thead>
              <tr>
                <th scope="col" className="w-20 sm:w-24">
                  <span className="sr-only">Service</span>
                  <span aria-hidden="true" className="block pb-2 text-left font-medium text-muted">
                    Provider
                  </span>
                </th>
                {rules.providers.map((p) => (
                  <th key={p.id} scope="col" className="pb-2 font-medium text-muted">
                    <span className="sr-only">{p.name}</span>
                    <span aria-hidden="true">{p.id}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rules.services.map((service) => (
                <tr key={service.id} className="border-t border-line">
                  <th scope="row" className="py-4 text-left font-medium">
                    {service.name}
                  </th>
                  {rules.providers.map((p) => {
                    const rule = service.allocationRules.find((r) => r.providerId === p.id);
                    return (
                      <td key={p.id}>
                        {rule && (
                          <span
                            className={`inline-block size-4 rounded-full border-2 border-primary align-middle sm:size-5 ${rule.isMandatory ? "bg-primary" : "bg-white"}`}
                          >
                            <span className="sr-only">
                              {rule.isMandatory ? "Always" : "Takes turns"}
                            </span>
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-4 flex flex-wrap gap-x-6 gap-y-2 border-t border-line pt-4 text-sm text-muted">
            <span className="flex items-center gap-2">
              <span className="size-3.5 rounded-full bg-primary" /> Receives every lead
            </span>
            <span className="flex items-center gap-2">
              <span className="size-3.5 rounded-full border-2 border-primary" /> Takes turns for the
              remaining places
            </span>
          </p>
        </section>
      )}
    </div>
  );
}
