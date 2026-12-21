/** Response shapes shared by the API and the browser. Dates are ISO strings in UTC. */
export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data?: T;
  code?: string;
  fieldErrors?: Record<string, string>;
}

export interface EnquiryResult {
  enquiryId: string;
  allocationStatus: "ALLOCATED" | "PENDING";
}

export type SubscriptionState = "NONE" | "PENDING" | "ACTIVE" | "EXPIRED" | "FAILED";

export interface ProviderSummary {
  id: number;
  name: string;
  isActive: boolean;
  services: string[];
  quotaLimit: number;
  usedQuota: number;
  remainingQuota: number;
  periodEnd: string;
  totalLeads: number;
  subscriptionStatus: SubscriptionState;
  subscriptionExpiresAt: string | null;
  renewalPending: boolean;
  recentLeads: {
    enquiryId: string;
    customerName: string;
    serviceName: string;
    assignedAt: string;
  }[];
}

export interface DashboardData {
  generatedAt: string;
  overview: {
    totalEnquiries: number;
    allocatedEnquiries: number;
    pendingEnquiries: number;
    totalAssignments: number;
    activeProviders: number;
    totalProviders: number;
    availableQuota: number;
  };
  services: { id: number; name: string }[];
  providers: ProviderSummary[];
}

export interface Lead {
  id: string;
  customerName: string;
  mobileNumber: string;
  city: string;
  serviceName: string;
  description: string;
  status: "ALLOCATED" | "PENDING";
  pendingReason: string | null;
  receivedAt: string;
  providers: { id: number; name: string }[];
}

export interface LeadPage {
  items: Lead[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface IntegrityCheck {
  name: string;
  passed: boolean;
  violations: number;
}

export interface ToolResult {
  title: string;
  passed: boolean;
  startedAt: string;
  durationMs: number;
  summary: { label: string; value: string | number }[];
  checks: { name: string; passed: boolean; detail: string }[];
  responses: { label: string; status: number; ms: number; summary: string }[];
  quotaChanges: { provider: string; before: string; after: string }[];
}

export interface ToolState {
  pending: { id: string; serviceName: string; reason: string; createdAt: string }[];
  pendingTotal: number;
  notifications: {
    id: string;
    providerName: string;
    status: "PENDING" | "PROCESSING" | "SENT" | "FAILED";
    attempts: number;
    lastError: string | null;
    nextRetryAt: string | null;
    updatedAt: string;
  }[];
  notificationCounts: Record<"PENDING" | "PROCESSING" | "SENT" | "FAILED", number>;
  paymentEvents: {
    id: string;
    providerName: string;
    eventType: string;
    status: "PROCESSED" | "IGNORED";
    outcome: string;
    createdAt: string;
  }[];
  audit: { id: string; action: string; entity: string; createdAt: string }[];
}
