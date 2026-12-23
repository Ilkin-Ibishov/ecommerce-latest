import { Router, type Request, type Response } from "express";
import { createHash } from "node:crypto";
import { GetInstallmentQuoteBody, PostCounterSaleBody, VoidCounterSaleBody } from "@workspace/api-zod";
import { priceCounterSale, type BundleDefinition, type PricingLine } from "@workspace/counter-pricing";
import type { Json } from "@workspace/supabase-types";
import { requireTeam, guard, can } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { callAdminRpc, sendDbError } from "../../lib/db-error";
import { parsePaginationQuery } from "../../lib/pagination";
import { bakuDayEnd, bakuDayStart } from "../../lib/baku-day";

// Counter sales (M3a design note Q2, §3). Express prices the sale with the shared module and
// posts it through post_counter_sale; the database computes every flag. The owner-only flags (M3 spec §13) and every
// cashier's sales need money.view (#538 §4.3, §9.2); without it they are stripped and the list is the caller's own.
const router = Router();

type Obj = { [k: string]: Json | undefined };
const asObj = (j: Json | null | undefined): Obj => (j && typeof j === "object" && !Array.isArray(j) ? j : {});
const OWNER_ONLY = ["total_mismatch", "price_mismatch", "reservation_override", "posted_after_count", "list_unit_price"];
const OWNER_PAYMENT_KEYS = ["commission_pct", "commission_fixed", "commission_est"];
function forViewer(sale: Obj, req: Request): Obj {
  const seesMoney = can(req, "money.view");
  const stripPayment = (p: Obj) =>
    seesMoney ? p : Object.fromEntries(Object.entries(p).filter(([k]) => !OWNER_PAYMENT_KEYS.includes(k)));
  const payments = Array.isArray(sale.counter_sale_payments)
    ? sale.counter_sale_payments.map((p) => stripPayment(asObj(p)))
    : sale.counter_sale_payments;
  if (seesMoney) return payments !== undefined ? { ...sale, counter_sale_payments: payments } : sale;
  const strip = (o: Obj) => Object.fromEntries(Object.entries(o).filter(([k]) => !OWNER_ONLY.includes(k)));
  const lines = Array.isArray(sale.lines) ? sale.lines.map((l) => strip(asObj(l))) : sale.lines;
  return { ...strip(sale), lines, ...(payments !== undefined ? { counter_sale_payments: payments } : {}) };
}

const LIST_COLUMNS =
  "id, sale_number, sold_at, posting_date, payment_method, total_amount, status, needs_owner_reason, approval_reasons, total_mismatch, voided_at, void_reason, cashier:users!counter_sales_cashier_id_fkey ( full_name )";
// The owner's list also carries each sale's flagged and discounted lines, so the page can say what was unusual about it.
const NOTED_LINES =
  "counter_sale_lines ( line_no, list_unit_price, charged_unit_price, discount_type, discount_value, line_discount, price_mismatch, reservation_override, posted_after_count, product_variants ( sku, products ( product_translations ( lang_code, title ) ) ) )";
const ANY_FLAG = "price_mismatch.eq.true,reservation_override.eq.true,posted_after_count.eq.true";
// A line discount is shown on the Sales page but is not a flag, so /admin/counter/flagged does not return it.
const ANY_NOTE = `${ANY_FLAG},line_discount.gt.0`;

router.post("/admin/counter/installment-quote", requireTeam, guard("POST /admin/counter/installment-quote"), async (req: Request, res: Response): Promise<void> => {
  const parsed = GetInstallmentQuoteBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_payment_channel" });
    return;
  }
  const { data, error } = await callAdminRpc(req.admin!, "installment_quote", {
    p_channel_id: parsed.data.channel_id,
    p_amount: parsed.data.amount,
    p_session_user: req.user!.id,
  });
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  res.json(data);
});

router.post("/admin/counter/sales", requireTeam, guard("POST /admin/counter/sales"), async (req: Request, res: Response): Promise<void> => {
  const parsed = PostCounterSaleBody.safeParse(req.body);
  const notWhole = (n: number | undefined) => n !== undefined && !Number.isInteger(n);
  if (!parsed.success || parsed.data.lines.some((l) => notWhole(l.quantity) || notWhole(l.counted_quantity))) {
    res.status(400).json({ error: "Invalid sale", details: parsed.success ? "quantities must be whole" : parsed.error.issues });
    return;
  }
  const body = parsed.data;
  const admin = req.admin!;

  // S13 replaced the old till bundles with gift boxes, and the till no longer offers them (#341). A line tagged with
  // an old bundle is refused: its price cut used to count against the seller's discount limit (#335).
  if (body.lines.some((l) => !!l.bundle_id)) {
    res.status(400).json({ error: "old_bundle", details: "Old bundles are no longer sold; sell a gift box instead" });
    return;
  }
  const bundles: BundleDefinition[] = [];

  // S13: gift box lines take no share of the sale discount.
  const { data: boxRows, error: boxErr } = await admin.from("product_variants")
    .select("id, products!inner ( kind )").in("id", [...new Set(body.lines.map((l) => l.variant_id))]).eq("products.kind", "bundle");
  if (boxErr) {
    sendDbError(req, res, boxErr);
    return;
  }
  const boxVariants = new Set((boxRows ?? []).map((r) => r.id as string));
  const lines: PricingLine[] = body.lines.map((l, i) => ({
    line_no: i + 1, variant_id: l.variant_id, quantity: l.quantity,
    charged_unit_price: l.charged_unit_price, bundle_id: l.bundle_id ?? null, no_sale_discount: boxVariants.has(l.variant_id),
    discount: l.discount_type && l.discount_value ? { type: l.discount_type, value: l.discount_value } : null,
  }));
  if (!body.payments && !body.payment_method) {
    res.status(400).json({ error: "invalid_payments", details: "payments or payment_method is needed" });
    return;
  }
  let priced;
  try {
    // S6: the sale discount is the seller's too; the database holds a sale above their discount limit for the owner.
    priced = priceCounterSale(lines, bundles, body.owner_discount);
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
    return;
  }

  const sale = {
    id: body.id, sold_at: body.sold_at.toISOString(), payment_method: body.payment_method ?? null,
    // S6: payment legs and the till customer; post_counter_sale checks both (ST084, ST085).
    ...(body.payments ? { payments: body.payments } : {}),
    ...(body.customer_id ? { customer_id: body.customer_id } : {}),
    note: body.note ?? null, displayed_total: body.displayed_total,
    bundle_discount: priced.bundle_discount, owner_discount: priced.owner_discount,
    total_amount: priced.total_amount,
    // The seller's till correction rides on its line (rule §3); post_counter_sale checks and writes it.
    lines: priced.lines.map((l) => {
      const sent = body.lines[l.line_no - 1];
      const counted = sent?.counted_quantity;
      return {
        line_no: l.line_no, variant_id: l.variant_id, quantity: l.quantity,
        charged_unit_price: l.charged_unit_price, bundle_id: l.bundle_id ?? null, net_line_total: l.net_line_total,
        ...(counted === undefined ? {} : { counted_quantity: counted }),
        // As typed, even half a pair: post_counter_sale checks it (ST096, ST097) and works out the amount itself.
        ...(sent?.discount_type === undefined ? {} : { discount_type: sent.discount_type }),
        ...(sent?.discount_value === undefined ? {} : { discount_value: sent.discount_value }),
      };
    }),
  };
  // Hash of the parsed request, not the priced object, so a resend hashes the same (audit A10.3).
  const hash = createHash("md5").update(JSON.stringify(body)).digest("hex");

  // One retry on deadlock/serialization failure; idempotency makes it safe (audit A7).
  let result = await admin.rpc("post_counter_sale", { p_sale: sale, p_payload_hash: hash, p_session_user: req.user!.id });
  if (result.error && ["40P01", "40001"].includes(result.error.code)) {
    result = await admin.rpc("post_counter_sale", { p_sale: sale, p_payload_hash: hash, p_session_user: req.user!.id });
  }
  if (result.error) {
    sendDbError(req, res, result.error);
    return;
  }
  const out = asObj(result.data);
  res.status(out.replayed ? 200 : 201).json(forViewer(out, req));
});

router.get("/admin/counter/sales", requireTeam, guard("GET /admin/counter/sales"), async (req: Request, res: Response): Promise<void> => {
  const parsed = parsePaginationQuery(req.query);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const { limit, offset, q } = parsed.data;
  const fromDate = typeof req.query.from === "string" ? req.query.from.trim() : "";
  const toDate = typeof req.query.to === "string" ? req.query.to.trim() : "";

  const seesAll = can(req, "money.view");
  let query = req.admin!.from("counter_sales")
    .select<string, Obj>(seesAll ? `${LIST_COLUMNS}, ${NOTED_LINES}` : LIST_COLUMNS, { count: "exact" });
  // Filters the embedded lines only: a sale without notes stays in the list with no lines.
  if (seesAll) query = query.or(ANY_NOTE, { referencedTable: "counter_sale_lines" });
  // §6: without money.view a cashier sees only their own till sales; money.view sees every sale.
  else query = query.eq("cashier_id", req.user!.id);
  if (typeof req.query.status === "string" && req.query.status.trim() !== "") {
    query = query.eq("status", req.query.status.trim());
  }
  if (fromDate) query = query.gte("posting_date", bakuDayStart(fromDate));
  if (toDate) query = query.lte("posting_date", bakuDayEnd(toDate));
  if (q) {
    const cleaned = q.replace(/^#/, "");
    if (/^\d+$/.test(cleaned)) {
      query = query.eq("sale_number", Number.parseInt(cleaned, 10));
    } else {
      // Non-numeric search cannot match integer sale_number
      res.json({ items: [], total: 0 });
      return;
    }
  }
  const { data, count, error } = await query
    .order("posting_date", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  res.json({
    items: (data ?? []).map((s) => forViewer(s, req)),
    total: count ?? 0,
  });
});

router.get("/admin/counter/sales/:id", requireTeam, guard("GET /admin/counter/sales/:id"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const id = String(req.params.id);
  let saleQuery = admin.from("counter_sales").select(
    "*, cashier:users!counter_sales_cashier_id_fkey ( full_name ), customer:counter_customers!counter_sales_customer_id_fkey ( name, phone ), counter_sale_payments ( method, amount, channel_id, markup_amount, commission_pct, commission_fixed, commission_est, payment_channels ( label, bank_name, term_months ) )",
  ).eq("id", id);
  // §6: another cashier's sale is "not found" without money.view, so its lines are never sent.
  if (!can(req, "money.view")) saleQuery = saleQuery.eq("cashier_id", req.user!.id);
  const [sale, lines, parts] = await Promise.all([
    saleQuery.maybeSingle(),
    admin.from("counter_sale_lines")
      .select("*, product_variants ( sku, products ( product_translations ( lang_code, title ) ) )")
      .eq("sale_id", id).order("line_no"),
    // S13 AC 15: a gift box line lists its parts on the receipt, without prices.
    admin.from("sale_line_parts")
      .select("line_no, part_no, quantity, product_variants ( sku, products ( product_translations ( lang_code, title ) ) )")
      .eq("sale_id", id).order("line_no").order("part_no"),
  ]);
  if (sale.error) {
    sendDbError(req, res, sale.error);
    return;
  }
  if (!sale.data) {
    res.status(404).json({ error: "Counter sale not found" });
    return;
  }
  const { payload_hash: _hash, ...header } = sale.data;
  const partsOf = (lineNo: number) => (parts.data ?? []).filter((p) => p.line_no === lineNo).map((p) => {
    const t = p.product_variants?.products?.product_translations ?? [];
    return { title: t.find((x) => x.lang_code === "az")?.title ?? t[0]?.title ?? p.product_variants?.sku ?? "", quantity: p.quantity };
  });
  const withParts = (lines.data ?? []).map((l) => ({ ...l, parts: partsOf(l.line_no) }));
  res.json(forViewer({ ...(header as Obj), lines: withParts as unknown as Json[] }, req));
});

router.post("/admin/counter/sales/:id/void", requireTeam, guard("POST /admin/counter/sales/:id/void"), async (req: Request, res: Response): Promise<void> => {
  const parsed = VoidCounterSaleBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "A void needs a reason" });
    return;
  }
  const id = String(req.params.id);
  const { data, error } = await req.admin!.rpc("void_counter_sale", { p_id: id, p_reason: parsed.data.reason, p_session_user: req.user!.id });
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  writeAudit({ admin: req.admin!, req, actorId: req.user!.id, action: "void_counter_sale", entityType: "counter_sale", entityId: id, details: parsed.data });
  res.json(data);
});

// S6: the seller who rang a sale up withdraws it while it waits for the owner's approval.
router.post("/admin/counter/sales/:id/withdraw", requireTeam, guard("POST /admin/counter/sales/:id/withdraw"), async (req: Request, res: Response): Promise<void> => {
  const id = String(req.params.id);
  const { data, error } = await req.admin!.rpc("withdraw_counter_sale", { p_id: id, p_session_user: req.user!.id });
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  writeAudit({ admin: req.admin!, req, actorId: req.user!.id, action: "withdraw_counter_sale", entityType: "counter_sale", entityId: id, details: {} });
  res.json(forViewer(asObj(data), req));
});

router.post("/admin/counter/sales/:id/post-pending", requireTeam, guard("POST /admin/counter/sales/:id/post-pending"), async (req: Request, res: Response): Promise<void> => {
  const id = String(req.params.id);
  const { data, error } = await req.admin!.rpc("post_pending_counter_sale", { p_id: id, p_session_user: req.user!.id });
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  writeAudit({ admin: req.admin!, req, actorId: req.user!.id, action: "post_pending_counter_sale", entityType: "counter_sale", entityId: id, details: {} });
  res.json(data);
});

router.get("/admin/counter/flagged", requireTeam, guard("GET /admin/counter/flagged"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const [lines, sales] = await Promise.all([
    admin.from("counter_sale_lines")
      .select("sale_id, line_no, variant_id, quantity, list_unit_price, charged_unit_price, price_mismatch, reservation_override, posted_after_count, counter_sales ( sale_number, posting_date, status )")
      .or(ANY_FLAG)
      .order("sale_id", { ascending: false })
      .order("line_no", { ascending: true })
      .limit(500),
    admin.from("counter_sales")
      .select("id, sale_number, posting_date, total_amount, displayed_total, status, needs_owner_reason, approval_reasons, total_mismatch")
      .or("status.eq.needs_owner,total_mismatch.eq.true")
      .order("posting_date", { ascending: false })
      .order("id", { ascending: false })
      .limit(500),
  ]);
  if (lines.error) {
    sendDbError(req, res, lines.error);
    return;
  }
  if (sales.error) {
    sendDbError(req, res, sales.error);
    return;
  }
  res.json({ lines: lines.data, sales: sales.data });
});

export default router;
