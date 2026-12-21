import type { Metadata } from "next";
import { EnquiryForm } from "@/components/forms/enquiry-form";
import { getServices } from "@/services/catalog";

export const metadata: Metadata = { title: "Request a service" };
export const dynamic = "force-dynamic";

export default async function RequestServicePage() {
  const services = await getServices();
  return (
    <div className="mx-auto max-w-xl">
      <h1 className="text-3xl font-semibold tracking-tight text-navy">Request a service</h1>
      <p className="mt-2 mb-7 text-muted">
        Tell us what you need. We share your request with three providers who offer that service.
      </p>
      <EnquiryForm services={services} />
    </div>
  );
}
