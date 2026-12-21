import "server-only";
import { db } from "@/lib/db";

export const getServices = () =>
  db().service.findMany({ select: { id: true, name: true }, orderBy: { id: "asc" } });

/** The live allocation rules, one row per service, for the home page. */
export async function getRules() {
  const [services, providers] = await Promise.all([
    db().service.findMany({
      orderBy: { id: "asc" },
      select: {
        id: true,
        name: true,
        allocationRules: { select: { providerId: true, isMandatory: true } },
      },
    }),
    db().provider.findMany({ orderBy: { id: "asc" }, select: { id: true, name: true } }),
  ]);
  return { services, providers };
}
