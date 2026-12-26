import type { Router } from "express";
import { z } from "zod";
import { orderNo, parseOrderNumberSearch } from "@workspace/common";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { ORDER_STATUSES } from "../../lib/order-status";
import { sendDbError } from "../../lib/db-error";
import { escapeIlike, fetchAllPaged, quotePostgrestValue } from "../../lib/pagination";
import { UUID_RE as EXPORT_UUID_RE } from "../../lib/param";

const CSV_FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = CSV_FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildOrdersCsv(orders: Array<Record<string, unknown>>): string {
  const headers = [
    "Order No",
    "Status",
    "Customer Name",
    "Phone",
    "Address",
    "Notes",
    "Total (AZN)",
    "Discount (AZN)",
    "Delivery (AZN)",
    "Date",
    "Cancel reason",
    "Cancelled by",
  ];
  const rows = orders.map((o) => [
    // #715: the store's running number ("1001"), the one staff say on the phone.
    orderNo({ id: String(o.id ?? ""), order_number: o.order_number as number | null | undefined }),
    o.status ?? "",
    o.customer_name ?? "",
    o.customer_phone ?? "",
    o.delivery_address ?? "",
    o.notes ?? "",
    Number(o.total_azn).toFixed(2),
    Number(o.discount_azn ?? 0).toFixed(2),
    o.delivery_fee_azn == null ? "" : Number(o.delivery_fee_azn).toFixed(2),
    new Date(String(o.created_at)).toLocaleString("az-AZ"),
    // #497: why and who for a cancelled order.
    o.cancel_reason ?? "",
    o.cancelled_by_role ?? "",
  ]);
  return [headers.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\n");
}

const OrdersExportQuerySchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  from: z.string().trim().optional(),
  to: z.string().trim().optional(),
  q: z.string().trim().optional(),
});

const EXPORT_SHORT_HEX_RE = /^#?([0-9a-f]{8})$/i;

function buildExportOrderSearchOrFilter(rawSearch: string): string {
  const trimmed = rawSearch.trim();
  const term = quotePostgrestValue(`%${escapeIlike(trimmed)}%`);
  const clauses = [`customer_name.ilike.${term}`, `customer_phone.ilike.${term}`];
  const bare = trimmed.startsWith("#") ? trimmed.slice(1) : trimmed;
  // #715: "1001" or "#1001" finds the order by its number; the old 8-character code still works.
  const number = parseOrderNumberSearch(trimmed);
  if (number !== null) clauses.push(`order_number.eq.${number}`);
  if (EXPORT_UUID_RE.test(bare)) {
    clauses.push(`id.eq.${bare.toLowerCase()}`);
  } else {
    const m = EXPORT_SHORT_HEX_RE.exec(trimmed);
    if (m) {
      const hex = m[1].toLowerCase();
      clauses.push(
        `and(id.gte.${hex}-0000-0000-0000-000000000000,id.lte.${hex}-ffff-ffff-ffff-ffffffffffff)`,
      );
    }
  }
  return clauses.join(",");
}

/** Register GET /admin/orders/export directly on the parent orders router (must be called before /:id routes). */
export function registerOrdersExportRoutes(router: Router): void {
router.get("/admin/orders/export", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const rawQuery: Record<string, unknown> = {};
  for (const k of ["status", "from", "to", "q"] as const) {
    const v = req.query[k];
    if (typeof v === "string" && v.trim() !== "") rawQuery[k] = v.trim();
    else if (v !== undefined && v !== "") rawQuery[k] = v;
  }
  const parsedQuery = OrdersExportQuerySchema.safeParse(rawQuery);
  if (!parsedQuery.success) {
    res.status(400).json({ error: "Invalid export query parameters" });
    return;
  }
  const { status, from, to, q } = parsedQuery.data;

  let fromIso: string | null = null;
  if (from) {
    const d = new Date(from);
    if (Number.isNaN(d.getTime())) {
      res.status(400).json({ error: "Invalid from date" });
      return;
    }
    fromIso = d.toISOString();
  }
  let toIso: string | null = null;
  if (to) {
    const d = new Date(to);
    if (Number.isNaN(d.getTime())) {
      res.status(400).json({ error: "Invalid to date" });
      return;
    }
    toIso = d.toISOString();
  }

  const { data: orders, error } = await fetchAllPaged<Record<string, unknown>>(async (rangeFrom, rangeTo) => {
    let query = ctx.admin
      .from("orders")
      .select("id, order_number, status, total_azn, discount_azn, delivery_fee_azn, customer_name, customer_phone, delivery_address, notes, created_at")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(rangeFrom, rangeTo);
    if (status) query = query.eq("status", status);
    if (fromIso) query = query.gte("created_at", fromIso);
    if (toIso) query = query.lte("created_at", toIso);
    if (q) query = query.or(buildExportOrderSearchOrFilter(q));
    return await query;
  });
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  // #497: why and who for the cancelled ones, kept apart from the order so a customer never reads it.
  const cancelledIds = orders.filter((o) => o.status === "cancelled").map((o) => String(o.id));
  const cancels = new Map<string, { reason: string | null; cancelled_by_role: string }>();
  for (let i = 0; i < cancelledIds.length; i += 200) {
    const { data: rows, error: cancelErr } = await ctx.admin
      .from("order_cancellations")
      .select("order_id, reason, cancelled_by_role")
      .in("order_id", cancelledIds.slice(i, i + 200));
    if (cancelErr) {
      sendDbError(req, res, cancelErr);
      return;
    }
    for (const r of rows ?? []) cancels.set(r.order_id, { reason: r.reason, cancelled_by_role: r.cancelled_by_role });
  }
  const csv = buildOrdersCsv(
    orders.map((o) => {
      const c = cancels.get(String(o.id));
      return c ? { ...o, cancel_reason: c.reason, cancelled_by_role: c.cancelled_by_role } : o;
    }),
  );
  const filename = `orders-${new Date().toISOString().slice(0, 10)}.csv`;
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send("\uFEFF" + csv); // BOM for Excel UTF-8
});
}
