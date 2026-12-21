"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import type { DashboardData, LeadPage } from "@/types/api";

/** Keeps running in a background tab, so a dashboard left open stays current. */
const polling = { refetchInterval: 2500, refetchIntervalInBackground: true } as const;

export const useDashboard = () =>
  useQuery({
    queryKey: ["dashboard"],
    queryFn: async () => (await api<DashboardData>("/api/dashboard")).data,
    ...polling,
  });

export interface LeadFilters {
  status: "ALLOCATED" | "PENDING";
  search: string;
  serviceId: string;
  providerId: string;
  page: number;
  pageSize: number;
}

export function useLeads(filters: LeadFilters) {
  const query = new URLSearchParams(
    Object.entries(filters).map(([key, value]) => [key, String(value)]),
  );
  return useQuery({
    queryKey: ["leads", filters],
    queryFn: async () => (await api<LeadPage>(`/api/leads?${query}`)).data,
    placeholderData: keepPreviousData,
    ...polling,
  });
}

export function useSubscribe() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (providerId: number) => api("/api/subscribe", "POST", { providerId }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["dashboard"] }),
  });
}

export function useDebounced<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
