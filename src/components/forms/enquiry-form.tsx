"use client";

import { CircleCheck, Clock } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { controlClass, Field } from "@/components/ui/field";
import { ErrorNotice } from "@/components/ui/feedback";
import { api, ApiError } from "@/lib/api-client";
import { enquirySchema } from "@/lib/validation";
import type { EnquiryResult } from "@/types/api";

const EMPTY = { customerName: "", mobileNumber: "", city: "", serviceId: "", description: "" };
type Values = typeof EMPTY;
type Errors = Partial<Record<keyof Values, string>>;

export function EnquiryForm({ services }: { services: { id: number; name: string }[] }) {
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<EnquiryResult | null>(null);

  const bind = (name: keyof Values) => ({
    name,
    value: values[name],
    disabled: submitting,
    onChange: (e: { target: { value: string } }) => {
      setValues((v) => ({ ...v, [name]: e.target.value }));
      setErrors((v) => ({ ...v, [name]: undefined }));
    },
  });

  function showErrors(next: Errors, form: HTMLFormElement) {
    setErrors(next);
    const first = (Object.keys(EMPTY) as (keyof Values)[]).find((key) => next[key]);
    // Controls are disabled while submitting, so focus after the re-render.
    if (first)
      requestAnimationFrame(() => form.querySelector<HTMLElement>(`[name="${first}"]`)?.focus());
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setFormError("");
    const parsed = enquirySchema.safeParse(values);
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues)
        next[issue.path[0] as keyof Values] ??= issue.message;
      return showErrors(next, form);
    }
    setSubmitting(true);
    try {
      const { data } = await api<EnquiryResult>("/api/enquiries", "POST", parsed.data);
      setResult(data);
      setValues(EMPTY);
      setErrors({});
    } catch (error) {
      const failure =
        error instanceof ApiError ? error : new ApiError("Something went wrong. Try again.", 0);
      if (failure.status === 409) {
        setFormError(
          "You have already sent an enquiry for this service with this mobile number. Choose another service, or wait for a provider to contact you.",
        );
      } else if (Object.keys(failure.fieldErrors).length > 0) showErrors(failure.fieldErrors, form);
      else setFormError(failure.message);
    } finally {
      setSubmitting(false);
    }
  }

  if (result) {
    const allocated = result.allocationStatus === "ALLOCATED";
    const Icon = allocated ? CircleCheck : Clock;
    return (
      <section role="status" className="rounded-lg border border-line bg-white p-6 sm:p-8">
        <Icon
          className={`size-9 ${allocated ? "text-success" : "text-warning"}`}
          aria-hidden="true"
        />
        <h2 className="mt-4 text-xl font-semibold text-navy">
          {allocated ? "Your enquiry is with three providers" : "Your enquiry is saved and waiting"}
        </h2>
        <p className="mt-2 text-muted">
          {allocated
            ? "They have your details and can contact you on the mobile number you gave."
            : "Not enough providers are free for this service right now. You do not need to send it again: the evaluator can retry it when providers are available."}
        </p>
        <p className="mt-4 text-sm text-muted">
          Reference <span className="font-medium text-ink">{result.enquiryId.slice(0, 8)}</span>
        </p>
        <Button variant="secondary" className="mt-6" onClick={() => setResult(null)}>
          Send another enquiry
        </Button>
      </section>
    );
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      className="space-y-5 rounded-lg border border-line bg-white p-6 sm:p-8"
    >
      {formError && <ErrorNotice>{formError}</ErrorNotice>}
      <Field id="customerName" label="Customer name" error={errors.customerName}>
        {(aria) => (
          <input
            {...aria}
            {...bind("customerName")}
            required
            maxLength={100}
            autoComplete="name"
            className={`${controlClass} h-11`}
          />
        )}
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          id="mobileNumber"
          label="Mobile number"
          hint="10-digit Indian number"
          error={errors.mobileNumber}
        >
          {(aria) => (
            <input
              {...aria}
              {...bind("mobileNumber")}
              required
              type="tel"
              maxLength={25}
              autoComplete="tel"
              className={`${controlClass} h-11`}
            />
          )}
        </Field>
        <Field id="city" label="City" error={errors.city}>
          {(aria) => (
            <input
              {...aria}
              {...bind("city")}
              required
              maxLength={80}
              autoComplete="address-level2"
              className={`${controlClass} h-11`}
            />
          )}
        </Field>
      </div>
      <Field id="serviceId" label="Service type" error={errors.serviceId}>
        {(aria) => (
          <select {...aria} {...bind("serviceId")} required className={`${controlClass} h-11`}>
            <option value="">Select a service</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field
        id="description"
        label="Description of requirement"
        hint={`${values.description.length} of 1000 characters`}
        error={errors.description}
      >
        {(aria) => (
          <textarea
            {...aria}
            {...bind("description")}
            required
            rows={5}
            maxLength={1000}
            className={`${controlClass} py-2.5`}
          />
        )}
      </Field>
      <Button type="submit" loading={submitting} className="w-full">
        {submitting ? "Sending enquiry" : "Send enquiry"}
      </Button>
    </form>
  );
}
