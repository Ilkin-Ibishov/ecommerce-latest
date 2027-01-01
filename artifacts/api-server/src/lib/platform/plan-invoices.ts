/**
 * Writes to store_plan_invoices (design note s15-plans-and-trial §2, §5).
 * Platform data: every query names the store id. Money is never collected here: an invoice is a
 * bank-transfer request that the platform owner confirms by hand (bible §7).
 */
import { getAdminSupabase } from "../supabase";
import { PLATFORM_SCOPE } from "../service-scope";
import { logger } from "../logger";
import { INVOICE_COLUMNS } from "./plan-io";
import { planPrice, type BillingInterval, type PlanId } from "./plan-catalog";

/** Reads across stores (lists, names, which store an invoice is in) use a platform client (#367). */
const platformDb = () => getAdminSupabase(PLATFORM_SCOPE);

export class PlanWriteError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
    this.name = "PlanWriteError";
  }
}

/** Voids the store's open (not yet "I paid") invoice, if any. A claimed invoice is left alone. */
export async function voidOpenInvoice(storeId: string): Promise<void> {
  const { error } = await getAdminSupabase(storeId)
    .from("store_plan_invoices")
    .update({ status: "void" })
    .eq("store_id", storeId)
    .eq("status", "open");
  if (error) throw new PlanWriteError(`void open invoice failed: ${error.message}`, error.code);
}

export async function createInvoice(storeId: string, plan: PlanId, interval: BillingInterval) {
  const { data, error } = await getAdminSupabase(storeId)
    .from("store_plan_invoices")
    .insert({ store_id: storeId, plan, billing_interval: interval, amount: planPrice(plan, interval), currency: "AZN" })
    .select(INVOICE_COLUMNS)
    .single();
  if (error) throw new PlanWriteError(`create invoice failed: ${error.message}`, error.code);
  return data;
}

/** The owner says the transfer was sent. Only an open invoice of this store can be claimed. */
export async function claimInvoice(storeId: string, invoiceId: string, now: Date) {
  const { data, error } = await getAdminSupabase(storeId)
    .from("store_plan_invoices")
    .update({ status: "claimed", claimed_at: now.toISOString() })
    .eq("id", invoiceId)
    .eq("store_id", storeId)
    .eq("status", "open")
    .select(INVOICE_COLUMNS)
    .maybeSingle();
  if (error) throw new PlanWriteError(`claim invoice failed: ${error.message}`, error.code);
  return data;
}

/** The store an invoice belongs to, so its write runs under that store; null when there is no such invoice. */
async function storeOfInvoice(invoiceId: string): Promise<string | null> {
  const { data, error } = await platformDb().from("store_plan_invoices").select("store_id").eq("id", invoiceId).maybeSingle();
  if (error) throw new PlanWriteError(`invoice read failed: ${error.message}`, error.code);
  return (data?.store_id as string | undefined) ?? null;
}

/** The platform owner confirms a transfer: the paid period is placed by confirm_plan_invoice. */
export async function confirmInvoice(invoiceId: string, actor: string, now: Date) {
  const storeId = await storeOfInvoice(invoiceId);
  // ST150 is confirm_plan_invoice's own "no such invoice" code, so the route answers 404 as before.
  if (!storeId) throw new PlanWriteError("confirm invoice failed: invoice not found", "ST150");
  const { data, error } = await getAdminSupabase(storeId).rpc("confirm_plan_invoice", {
    p_invoice_id: invoiceId,
    p_actor: actor,
    p_now: now.toISOString(),
  });
  if (error) throw new PlanWriteError(`confirm invoice failed: ${error.message}`, error.code);
  return data;
}

/** The platform owner found no transfer. Only an open or claimed invoice can be rejected. */
export async function rejectInvoice(invoiceId: string, actor: string, now: Date) {
  const storeId = await storeOfInvoice(invoiceId);
  if (!storeId) return null;
  const { data, error } = await getAdminSupabase(storeId)
    .from("store_plan_invoices")
    .update({ status: "rejected", decided_at: now.toISOString(), decided_by: actor })
    .eq("id", invoiceId)
    .in("status", ["open", "claimed"])
    .select(INVOICE_COLUMNS)
    .maybeSingle();
  if (error) throw new PlanWriteError(`reject invoice failed: ${error.message}`, error.code);
  return data;
}

export async function listInvoices(status: string | null) {
  let q = platformDb()
    .from("store_plan_invoices")
    .select(`${INVOICE_COLUMNS}, stores(slug)`)
    // Claims wait oldest first (their 3-day grace runs), so the cut at 200 never drops the most urgent ones.
    .order(status === "claimed" ? "claimed_at" : "created_at", { ascending: status === "claimed" })
    .limit(200);
  if (status) q = q.eq("status", status);
  const { data, error } = await q;
  if (error) throw new PlanWriteError(`list invoices failed: ${error.message}`, error.code);
  const rows = data ?? [];
  const names = await storeNames(rows.map((r) => r.store_id));
  return rows.map((r) => ({ ...r, store_name: names.get(r.store_id) ?? null }));
}

/**
 * Display names from site_settings.store_name ({az, en, ru}), so the platform owner can match a transfer to
 * a shop. A name that cannot be read is left out (the slug still names the store); the list never fails on it.
 */
async function storeNames(storeIds: string[]): Promise<Map<string, string>> {
  const ids = [...new Set(storeIds)];
  const out = new Map<string, string>();
  if (ids.length === 0) return out;
  const { data, error } = await platformDb().from("site_settings").select("store_id, store_name").in("store_id", ids);
  if (error || !data) {
    logger.warn({ err: error }, "platform plan invoices: store names not read");
    return out;
  }
  for (const row of data) {
    const name = pickStoreName(row.store_name);
    if (name) out.set(row.store_id, name);
  }
  return out;
}

/** az first (the shops' language), then en, then ru; blank values are skipped. */
export function pickStoreName(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  for (const key of ["az", "en", "ru"]) {
    const s = v[key];
    if (typeof s === "string" && s.trim()) return s.trim();
  }
  return null;
}
