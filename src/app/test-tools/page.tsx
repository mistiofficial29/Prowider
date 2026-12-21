import type { Metadata } from "next";
import { cookies } from "next/headers";
import { LoginForm } from "@/components/testing/login-form";
import { ToolPanel } from "@/components/testing/tool-panel";
import { isValidSession, SESSION_COOKIE } from "@/lib/security";
import { getServices } from "@/services/catalog";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Test tools", robots: { index: false } };

/** The session is checked on the server; without it the panel is never sent. */
export default async function TestToolsPage() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!isValidSession(token)) return <LoginForm destination="Test tools" />;
  return <ToolPanel services={await getServices()} />;
}
