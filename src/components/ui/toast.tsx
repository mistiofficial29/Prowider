"use client";

import { useEffect } from "react";
import { CircleCheck, CircleAlert, X } from "lucide-react";

export type ToastMessage = { text: string; error?: boolean };

export function Toast({
  message,
  onDismiss,
}: {
  message: ToastMessage | null;
  onDismiss: () => void;
}) {
  useEffect(() => {
    if (!message || message.error) return;
    const timer = window.setTimeout(onDismiss, 5500);
    return () => window.clearTimeout(timer);
  }, [message, onDismiss]);
  if (!message) return null;
  const Icon = message.error ? CircleAlert : CircleCheck;
  return (
    <aside className="fixed right-4 bottom-4 left-4 z-50 flex max-w-[calc(100%-2rem)] items-start gap-3 rounded-lg border border-line bg-white p-4 shadow-lg sm:left-auto sm:w-96">
      <Icon
        className={`mt-0.5 size-5 shrink-0 ${message.error ? "text-danger" : "text-success"}`}
        aria-hidden="true"
      />
      <p role={message.error ? "alert" : "status"} className="min-w-0 flex-1 text-sm text-ink">
        {message.text}
      </p>
      <button
        aria-label="Dismiss notification"
        type="button"
        onClick={onDismiss}
        className="rounded p-1 text-muted"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </aside>
  );
}
