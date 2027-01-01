import type { Request } from "express";
import { parseOrderNumberSearch, uuidPrefixOrClause } from "@workspace/common";
import { UUID_RE } from "./param";

type StoreDb = NonNullable<Request["admin"]>;

const SHORT_HEX_RE = /^[0-9a-f]{8}$/i;

/**
 * #354: what a search on the returns list means, as one PostgREST `.or(...)` filter on `customer_returns`.
 * A receipt number ("125", "#125") or an order number ("1001") is looked up first, so the filter holds only ids the
 * store's own database returned; a full uuid matches the order or the sale; an 8-character code matches the order's
 * short code (receipts have no short code). `filter: null` means nothing can match.
 */
export async function returnSearchFilter(
  db: StoreDb,
  rawSearch: string,
): Promise<{ ok: true; filter: string | null } | { ok: false; error: unknown }> {
  const bare = rawSearch.trim().replace(/^#\s*/, "");
  if (UUID_RE.test(bare)) {
    const id = bare.toLowerCase();
    return { ok: true, filter: `order_id.eq.${id},sale_id.eq.${id}` };
  }
  const clauses: string[] = [];
  // An old 8-digit short code is also a valid number, so it keeps both meanings.
  if (SHORT_HEX_RE.test(bare)) clauses.push(uuidPrefixOrClause("order_id", bare));
  if (/^\d{1,15}$/.test(bare)) {
    const saleNumber = Number.parseInt(bare, 10);
    const orderNumber = parseOrderNumberSearch(bare);
    const [sales, orders] = await Promise.all([
      saleNumber > 0 ? db.from("counter_sales").select("id").eq("sale_number", saleNumber) : null,
      orderNumber !== null ? db.from("orders").select("id").eq("order_number", orderNumber) : null,
    ]);
    if (sales?.error) return { ok: false, error: sales.error };
    if (orders?.error) return { ok: false, error: orders.error };
    const saleIds = (sales?.data ?? []).map((s) => s.id);
    const orderIds = (orders?.data ?? []).map((o) => o.id);
    if (saleIds.length > 0) clauses.push(`sale_id.in.(${saleIds.join(",")})`);
    if (orderIds.length > 0) clauses.push(`order_id.in.(${orderIds.join(",")})`);
  }
  return { ok: true, filter: clauses.length > 0 ? clauses.join(",") : null };
}
