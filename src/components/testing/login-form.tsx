"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { controlClass, Field } from "@/components/ui/field";
import { api } from "@/lib/api-client";

export function LoginForm() {
  const router = useRouter();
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
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Sign-in failed");
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-sm">
      <h1 className="text-3xl font-semibold tracking-tight text-navy">Test tools</h1>
      <p className="mt-2 mb-7 text-muted">Sign in with the evaluator password to run the tests.</p>
      <form onSubmit={submit} noValidate className="space-y-5 rounded-lg border border-line bg-white p-6">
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
