"use client";

import { useState } from "react";
import { Button } from "./button";
import { api } from "@/lib/api-client";

export function SignOut() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function signOut() {
    setBusy(true);
    setError("");
    try {
      await api("/api/test-tools/session", "DELETE");
      // Discard the client cache, including any customer records.
      window.location.reload();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Sign out failed. Try again.");
      setBusy(false);
    }
  }
  return (
    <div className="space-y-1">
      <Button size="sm" variant="secondary" onClick={signOut} loading={busy}>
        Sign out
      </Button>
      {error && (
        <p role="alert" className="text-sm text-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
}
