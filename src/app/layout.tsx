import "@fontsource-variable/inter";
import "./globals.css";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppProviders } from "@/components/providers";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: { default: "Prowider", template: "%s | Prowider" },
  description: "Collects service enquiries and distributes each one to three providers.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-white focus:p-3"
        >
          Skip to content
        </a>
        <SiteHeader />
        <p className="border-b border-line bg-white px-4 py-2 text-center text-sm text-muted">
          Evaluation environment. Use made-up details only: submitted enquiries are visible to
          signed-in evaluators.
        </p>
        <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
          <AppProviders>{children}</AppProviders>
        </main>
      </body>
    </html>
  );
}
