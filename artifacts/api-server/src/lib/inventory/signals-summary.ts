/**
 * The inventory signal counts with the low-stock list they are counted from, behind
 * GET /admin/inventory/signals/summary and GET /admin/today.
 */
import type { Request } from "express";
import { z } from "zod";
import { storeDb } from "../store-db";
import { logger } from "../logger";

export const lowStockRowSchema = z.object({
  variant_id: z.string().uuid(),
  product_id: z.string().uuid(),
  product_title: z.string().nullable(),
  variant_sku: z.string().nullable(),
  barcode: z.string().nullable(),
  unit_of_measure: z.string().nullable(),
  on_hand: z.coerce.number(),
  reserved_quantity: z.coerce.number(),
  available_quantity: z.coerce.number(),
  threshold: z.coerce.number(),
  status: z.enum(["out", "low"]),
});
type RpcResult = { data: unknown; error: { message: string } | null };
interface FilterableRpc extends PromiseLike<RpcResult> {
  in(column: "variant_id", values: string[]): PromiseLike<RpcResult>;
}

type CountResult = { count: number | null; error: { message: string } | null };
interface CountableRpc extends PromiseLike<CountResult> {
  eq(column: "has_enough_data", value: boolean): PromiseLike<CountResult>;
}
/** Count only: the database counts, no rows are sent. */
const COUNT_ONLY = { count: "exact", head: true } as const;

interface SignalsCountClient {
  rpc(fn: "get_dead_stock_signals", args: { p_days: number }, options: typeof COUNT_ONLY): PromiseLike<CountResult>;
  rpc(fn: "get_reorder_suggestions", args: { p_window_days: number; p_target_days: number; p_min_sales: number }, options: typeof COUNT_ONLY): CountableRpc;
}

interface SignalsRpcClient {
  rpc(fn: "get_low_stock_signals", args: { p_search: string | null; p_status: string | null }): Promise<{ data: unknown; error: { message: string } | null }>;
  rpc(fn: "get_dead_stock_signals", args: { p_days: number }): FilterableRpc;
  rpc(fn: "get_reorder_suggestions", args: { p_window_days: number; p_target_days: number; p_min_sales: number }): Promise<{ data: unknown; error: { message: string } | null }>;
}

export function getSignalsClient(admin: unknown): SignalsRpcClient {
  return admin as unknown as SignalsRpcClient;
}

export interface SignalSettings {
  deadStockDays: number;
  reorderTargetDays: number;
  reorderWindowDays: number;
  reorderMinSales: number;
}

const DEFAULT_SIGNAL_SETTINGS: SignalSettings = {
  deadStockDays: 90,
  reorderTargetDays: 60,
  reorderWindowDays: 28,
  reorderMinSales: 3,
};

function parsePositiveIntSetting(value: string | undefined, defaultValue: number): number {
  if (value === undefined) return defaultValue;
  const num = Number(value);
  return Number.isInteger(num) && num >= 1 ? num : defaultValue;
}

export function parseSignalSettings(rows: { key: string; value: string }[]): SignalSettings {
  const map = new Map<string, string>();
  for (const row of rows) {
    map.set(row.key, row.value);
  }

  return {
    deadStockDays: parsePositiveIntSetting(map.get("dead_stock_days"), DEFAULT_SIGNAL_SETTINGS.deadStockDays),
    reorderTargetDays: parsePositiveIntSetting(map.get("reorder_target_days"), DEFAULT_SIGNAL_SETTINGS.reorderTargetDays),
    reorderWindowDays: parsePositiveIntSetting(map.get("reorder_velocity_window_days"), DEFAULT_SIGNAL_SETTINGS.reorderWindowDays),
    reorderMinSales: parsePositiveIntSetting(map.get("reorder_min_sales"), DEFAULT_SIGNAL_SETTINGS.reorderMinSales),
  };
}

export async function getSignalSettings(req: Request): Promise<SignalSettings> {
  try {
    const admin = storeDb(req);
    const { data, error } = await admin
      .from("store_settings")
      .select("key, value")
      .in("key", [
        "dead_stock_days",
        "reorder_target_days",
        "reorder_velocity_window_days",
        "reorder_min_sales",
      ]);

    if (error) {
      (req.log || logger).error({ error: error.message }, "Failed to fetch store_settings for inventory signals");
      return parseSignalSettings([]);
    }

    return parseSignalSettings((data ?? []) as { key: string; value: string }[]);
  } catch (err) {
    (req.log || logger).error({ err }, "Exception fetching store_settings for inventory signals");
    return parseSignalSettings([]);
  }
}

/**
 * `seesReorder`: the caller holds stock.adjust; without it the reorder count is null and is not asked for.
 * The answer keeps `parseError` apart from `error` on purpose: `error` is the database's (sendDbError maps its code
 * to a status), while `parseError` is a ZodError on rows the database did return, which is always our bug (500,
 * logged with its issues) and has no code to map.
 */
export async function loadSignalsSummary(req: Request, seesReorder: boolean) {
  const admin = storeDb(req);
  const client = getSignalsClient(admin);
  const settings = await getSignalSettings(req);
  const counter = admin as unknown as SignalsCountClient;

  const [lowRes, deadRes, reorderRes] = await Promise.all([
    client.rpc("get_low_stock_signals", { p_search: null, p_status: null }),
    counter.rpc("get_dead_stock_signals", { p_days: settings.deadStockDays }, COUNT_ONLY),
    seesReorder
      ? counter.rpc("get_reorder_suggestions", {
          p_window_days: settings.reorderWindowDays,
          p_target_days: settings.reorderTargetDays,
          p_min_sales: settings.reorderMinSales,
        }, COUNT_ONLY).eq("has_enough_data", true)
      : Promise.resolve({ count: null, error: null }),
  ]);

  const error = lowRes.error ?? deadRes.error ?? reorderRes.error;
  if (error) return { data: null, error, parseError: null };

  const parsed = z.array(lowStockRowSchema).safeParse(lowRes.data ?? []);
  if (!parsed.success) return { data: null, error: null, parseError: parsed.error };
  const lowRows = parsed.data;

  return {
    data: {
      low_stock_count: lowRows.length,
      out_of_stock_count: lowRows.filter((r) => r.status === "out").length,
      dead_stock_count: deadRes.count ?? 0,
      reorder_suggestions_count: seesReorder ? reorderRes.count ?? 0 : null,
      low_stock: lowRows,
    },
    error: null,
    parseError: null,
  };
}
