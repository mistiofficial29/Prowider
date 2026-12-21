import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Dashboard } from "@/components/dashboard/dashboard";
import { LoginForm } from "@/components/testing/login-form";
import { isValidSession, SESSION_COOKIE } from "@/lib/security";

export const metadata: Metadata = { title: "Provider dashboard", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!isValidSession(token)) return <LoginForm destination="Provider dashboard" />;
  return <Dashboard />;
}
