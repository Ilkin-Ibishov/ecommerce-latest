import { apiUrl } from "@/lib/api";
import { adminFetch, adminJson } from "@/lib/admin-fetch";

export const AGED_HOLD_HOURS_DEFAULT = "48";
export const AGED_HOLD_HOUR_OPTIONS = ["24", "48", "72", "168"] as const;
export type AgedHoldHoursOption = (typeof AGED_HOLD_HOUR_OPTIONS)[number];

export interface AgedOrderHoldRow {
  id: string;
  /** #715: the store's running order number, shown as "#1001". */
  order_number?: number | null;
  status: string;
  source: string;
  customer_name: string;
  customer_phone: string;
  total_azn: number;
  created_at: string;
  oldest_hold_at: string;
  held_units: number;
  held_lines: number;
  age_hours: number;
  unanswered_calls: number;
  no_answer: boolean;
}

export function parseAgedHoldHours(raw: string | null | undefined): AgedHoldHoursOption {
  return (AGED_HOLD_HOUR_OPTIONS as readonly string[]).includes(raw ?? "")
    ? (raw as AgedHoldHoursOption)
    : AGED_HOLD_HOURS_DEFAULT;
}

export function agedOrderHoldsHref(page = 1, hours: string = AGED_HOLD_HOURS_DEFAULT): string {
  const ps = new URLSearchParams({ view: "aged_holds" });
  if (hours !== AGED_HOLD_HOURS_DEFAULT) ps.set("hours", hours);
  if (page > 1) ps.set("page", String(page));
  return `/admin/orders?${ps.toString()}`;
}

export function agedOrderHoldsApiUrl(args: { hours?: string; limit?: number; offset?: number; countOnly?: boolean }): string {
  const ps = new URLSearchParams({ hours: args.hours ?? AGED_HOLD_HOURS_DEFAULT });
  if (args.limit !== undefined) ps.set("limit", String(args.limit));
  if (args.offset !== undefined) ps.set("offset", String(args.offset));
  if (args.countOnly) ps.set("count_only", "true");
  return `${apiUrl("/admin/orders/aged-holds")}?${ps.toString()}`;
}

export async function fetchAgedOrderHolds(args: {
  hours: string;
  limit: number;
  offset: number;
  signal: AbortSignal;
}): Promise<{ rows: AgedOrderHoldRow[]; count: number }> {
  const res = await adminJson<{ items?: AgedOrderHoldRow[]; total?: number }>(
    agedOrderHoldsApiUrl(args),
    { signal: args.signal },
  );
  return {
    rows: res.items ?? [],
    count: typeof res.total === "number" ? res.total : 0,
  };
}

export async function fetchAgedOrderHoldsCount(signal?: AbortSignal): Promise<number> {
  const res = await adminFetch(agedOrderHoldsApiUrl({ limit: 1, countOnly: true }), { signal }).catch(() => null);
  if (!res?.ok) return 0;
  const data = await res.json().catch(() => null);
  return typeof data?.total === "number" ? data.total : 0;
}
