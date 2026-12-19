/**
 * Store list and store detail of the platform console (board 44 "Platforma idarəsi", design D).
 * Shapes follow GET /platform/stores (lib/platform/dashboard.ts: metrics are nested) and
 * GET /platform/stores/:id. Pure helpers stay here so they are unit-tested without a page.
 */
import type { Tone } from "@/lib/design/tones";
import type { PendingPlanInvoice } from "./plan-payments";
import { platformFetch } from "./fetch";

export interface StoreMetrics {
  order_count: number | null;
  revenue_total: string | null;
  traffic_count: number | null;
  available: boolean;
}

export interface StoreListRow {
  id: string;
  name: string;
  platform_status: string;
  subscription_status: string;
  plan: string | null;
  metrics?: StoreMetrics | null;
}

export interface StoreDetail extends StoreListRow {
  owner_email: string | null;
  owner_name: string | null;
  created_at: string | null;
  /** The store's id in the shared database, which plan invoices carry as store_id. */
  shared_store_id?: string | null;
}

export const SUBSCRIPTION_STATUSES = ["trialing", "active", "past_due", "cancelled"] as const;

/** A store the platform stopped (suspended, disabled) shows that; otherwise its subscription state. */
const PLATFORM_STOPS = new Set(["suspended", "disabled"]);

const TONE: Record<string, Tone> = {
  trialing: "warning",
  active: "success",
  past_due: "danger",
  cancelled: "info",
  suspended: "danger",
  disabled: "danger",
};

export interface StoreState {
  /** Key under PlatformConsole.state in the dictionaries. */
  key: string;
  tone: Tone;
}

export function storeState(row: Pick<StoreListRow, "platform_status" | "subscription_status">): StoreState {
  const key = PLATFORM_STOPS.has(row.platform_status) ? row.platform_status : row.subscription_status;
  return { key, tone: TONE[key] ?? "info" };
}

/** Metrics count only when the cache row is there and marked available. */
export function metricsOf(row: Pick<StoreListRow, "metrics">): StoreMetrics | null {
  return row.metrics && row.metrics.available ? row.metrics : null;
}

/** The invoice that waits for this store, "I paid" first (the list comes ordered by orderPending). */
export function pendingFor(
  invoices: PendingPlanInvoice[],
  sharedStoreId: string | null | undefined,
): PendingPlanInvoice | null {
  if (!sharedStoreId) return null;
  return invoices.find((inv) => inv.store_id === sharedStoreId) ?? null;
}

export interface StorePage {
  rows: StoreListRow[];
  count: number;
}

export async function fetchStores(
  args: { page: number; pageSize: number; subscriptionStatus: string },
  signal?: AbortSignal,
): Promise<StorePage> {
  const params = new URLSearchParams();
  params.set("page", String(args.page));
  params.set("pageSize", String(args.pageSize));
  if (args.subscriptionStatus) params.set("subscription_status", args.subscriptionStatus);
  const res = await platformFetch(`/platform/stores?${params.toString()}`, { signal });
  if (!res.ok) throw new Error(`Failed to fetch stores: ${res.status}`);
  const json = (await res.json()) as { data?: StoreListRow[]; total?: number };
  return { rows: json.data ?? [], count: json.total ?? 0 };
}

export async function fetchStore(id: string, signal?: AbortSignal): Promise<StoreDetail> {
  const res = await platformFetch(`/platform/stores/${encodeURIComponent(id)}`, { signal });
  if (!res.ok) throw new Error(`Failed to fetch store: ${res.status}`);
  const json = (await res.json()) as { data: StoreDetail };
  return json.data;
}

/** Suspend or reactivate; true when the API took it. */
export async function setStoreLive(id: string, live: boolean): Promise<boolean> {
  const action = live ? "reactivate" : "suspend";
  try {
    const res = await platformFetch(`/platform/stores/${encodeURIComponent(id)}/${action}`, { method: "POST" });
    return res.ok;
  } catch {
    return false;
  }
}
