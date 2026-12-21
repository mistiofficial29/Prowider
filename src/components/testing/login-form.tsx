"use client";

import { ShieldCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { controlClass, Field } from "@/components/ui/field";
import { api } from "@/lib/api-client";

export function LoginForm({ destination }: { destination: string }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!password) return setError("Enter the password");
    setLoading(true);
    setError("");
    try {
      await api("/api/test-tools/session", "POST", { password });
      window.location.reload();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Sign-in failed");
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-md py-8">
      <div className="mb-6">
        <div className="mb-5 flex size-12 items-center justify-center rounded-lg bg-navy text-white">
          <ShieldCheck className="size-6" aria-hidden="true" />
        </div>
        <h1 className="text-3xl font-semibold tracking-tight text-navy">Evaluator sign in</h1>
        <p className="mt-2 text-muted">
          Sign in to access {destination.toLowerCase()} securely. Customer enquiries remain public.
        </p>
      </div>
      <form
        onSubmit={submit}
        noValidate
        className="space-y-5 rounded-lg border border-line bg-white p-6"
      >
        <Field id="password" label="Evaluator password" error={error}>
          {(aria) => (
            <input
              {...aria}
              type="password"
              autoComplete="current-password"
              maxLength={200}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={`${controlClass} h-11`}
            />
          )}
        </Field>
        <Button type="submit" loading={loading} className="w-full">
          Sign in
        </Button>
      </form>
    </div>
  );
}
