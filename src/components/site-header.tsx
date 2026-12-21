"use client";

import { FlaskConical, LayoutDashboard, Send } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "./logo";

const LINKS = [
  { href: "/request-service", label: "Request Service", short: "Request", icon: Send },
  { href: "/dashboard", label: "Provider Dashboard", short: "Dashboard", icon: LayoutDashboard },
  { href: "/test-tools", label: "Test Tools", short: "Tests", icon: FlaskConical },
];

export function SiteHeader() {
  const pathname = usePathname();
  return (
    <header className="bg-navy text-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-8 px-4 sm:px-6">
        <Link href="/" className="py-3.5" aria-label="Prowider home">
          <Logo />
        </Link>
        <nav aria-label="Main" className="-mx-1 flex">
          {LINKS.map(({ href, label, short, icon: Icon }) => {
            const active = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-2 border-b-2 px-3 py-4 text-sm font-medium ${
                  active
                    ? "border-primary text-white"
                    : "border-transparent text-slate-300 hover:text-white"
                }`}
              >
                <Icon className="size-4" aria-hidden="true" />
                <span className="hidden md:inline">{label}</span>
                <span className="md:hidden">{short}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
