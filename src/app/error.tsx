"use client";

import { Button } from "@/components/ui/button";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <h1 className="text-2xl font-semibold">This page could not be loaded</h1>
      <p className="mt-2 mb-6 text-muted">
        The database may be unavailable. Wait a moment, then try again.
      </p>
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
