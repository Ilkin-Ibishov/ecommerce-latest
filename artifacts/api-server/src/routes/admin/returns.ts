import { createHash } from "node:crypto";
import { Router, type Request, type Response } from "express";
import type { Json } from "@workspace/supabase-types";
import {
  CreateCustomerReturnBody,
  ExchangeCustomerReturnBody,
  GetCustomerReturnSourceQueryParams,
  ListCustomerReturnsQueryParams,
  PreviewCustomerReturnBody,
  RejectCustomerReturnBody,
} from "@workspace/api-zod";
import { requireTeam, guard, can } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";
import { readIdempotencyKey } from "../../lib/idempotency";
import { parsePaginationQuery } from "../../lib/pagination";
import { param, UUID_RE } from "../../lib/param";
import { orderNumbersById } from "../../lib/order-number";
import { variantTitle } from "../../lib/variant-title";

// S11 (rules §5, §4 and §11, design note s11-returns §4): customer returns. Staff and owner look up a sale or order,
// preview and record a return; the owner's posts at once, a seller's waits. Only the owner approves or rejects. The
// database checks every rule (quantity left, 14 days, payment split, box parts) and writes stock and money together.
const router = Router();

const isQepik = (n: number) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6;

type ReturnBody = ReturnType<typeof CreateCustomerReturnBody.parse>;

// The body the database checks, with only the fields that belong to its source.
function toPayload(body: ReturnBody): { [key: string]: Json | undefined } {
  const note = body.note?.trim() || undefined;
  if (body.source === "counter_sale") {
    return {
      source: body.source,
      sale_id: body.sale_id,
      lines: body.lines.map((l) => ({ line_no: l.line_no, quantity: l.quantity, reason: l.reason })),
      ...(note ? { note } : {}),
    };
  }
  return {
    source: body.source,
    order_id: body.order_id,
    ...(body.method ? { method: body.method } : {}),
    ...(body.transfer_amount !== undefined ? { transfer_amount: body.transfer_amount } : {}),
    lines: body.lines.map((l) => ({ order_item_id: l.order_item_id, quantity: l.quantity, reason: l.reason })),
    ...(note ? { note } : {}),
  };
}

function validBody(body: ReturnBody): boolean {
  if (body.transfer_amount !== undefined && !isQepik(body.transfer_amount)) return false;
  if (body.source === "counter_sale") {
    return !!body.sale_id && body.lines.length > 0 && body.lines.every((l) => Number.isInteger(l.line_no));
  }
  return !!body.order_id && body.lines.every((l) => !!l.order_item_id && Number.isInteger(l.quantity));
}

/** #715: an order return names the order by its running number; the database function answers with its id only. */
async function withOrderNumber(req: Request, ret: Record<string, unknown> | null): Promise<Record<string, unknown> | null> {
  if (!ret || typeof ret.order_id !== "string") return ret;
  const numbers = await orderNumbersById(req.admin!, [ret.order_id]);
  return { ...ret, order_number: numbers.get(ret.order_id) ?? null };
}

/** #779: attach product and variant option titles so lines without SKU never render as "—". */
async function withLineTitles(req: Request, ret: Record<string, unknown> | null): Promise<Record<string, unknown> | null> {
  if (!ret || !Array.isArray(ret.lines) || ret.lines.length === 0) return ret;
  const lines = ret.lines as Array<Record<string, unknown>>;
  const variantIds = [...new Set(lines.map((l) => l.variant_id).filter((id): id is string => typeof id === "string"))];
  if (variantIds.length === 0) return ret;

  const { data: variants } = await req.admin!
    .from("product_variants")
    .select("id, products(product_translations(lang_code, title)), variant_option_values(product_option_values(value, product_option_types(name, sort_order)))")
    .in("id", variantIds);

  if (!variants || variants.length === 0) return ret;
  const byVariant = new Map<string, { product_title: string | null; variant_title: string | null }>();
  for (const v of variants) {
    const translations = (v.products as { product_translations?: Array<{ lang_code?: string; title?: string }> } | null)?.product_translations ?? [];
    const productTitle = translations.find((tr) => tr.lang_code === "az")?.title ?? translations[0]?.title ?? null;
    const optionTitle = variantTitle(v.variant_option_values, productTitle ?? "");
    const variantLabel = optionTitle && optionTitle !== productTitle ? optionTitle : null;
    byVariant.set(v.id, { product_title: productTitle, variant_title: variantLabel });
  }

  return {
    ...ret,
    lines: lines.map((l) => {
      const info = typeof l.variant_id === "string" ? byVariant.get(l.variant_id) : undefined;
      return info ? { ...l, ...info } : l;
    }),
  };
}

router.get("/admin/returns/source", requireTeam, guard("GET /admin/returns/source"), async (req: Request, res: Response): Promise<void> => {
  const parsed = GetCustomerReturnSourceQueryParams.safeParse(req.query);
  const q = parsed.success ? parsed.data : undefined;
  if (!q || (q.sale_number === undefined) === (q.order_id === undefined)) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const { data, error } = await req.admin!.rpc("customer_return_source", {
    p_source: q.sale_number !== undefined ? "counter_sale" : "order",
    p_sale_number: q.sale_number ?? undefined,
    p_order_id: q.order_id ?? undefined,
  });
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to load a return source" });
    return;
  }
  res.json(await withOrderNumber(req, data as Record<string, unknown> | null));
});

router.post("/admin/returns/preview", requireTeam, guard("POST /admin/returns/preview"), async (req: Request, res: Response): Promise<void> => {
  const parsed = PreviewCustomerReturnBody.safeParse(req.body);
  if (!parsed.success || !validBody(parsed.data)) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const { data, error } = await req.admin!.rpc("preview_customer_return", {
    p_payload: toPayload(parsed.data),
    p_actor: req.user!.id,
  });
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to preview a return" });
    return;
  }
  res.json(data);
});

router.post("/admin/returns", requireTeam, guard("POST /admin/returns"), async (req: Request, res: Response): Promise<void> => {
  const idem = readIdempotencyKey(req);
  if (!idem.ok) {
    res.status(idem.status).json(idem.body);
    return;
  }
  if (!idem.key) {
    res.status(400).json({ error: "idempotency_key_required" });
    return;
  }
  const parsed = CreateCustomerReturnBody.safeParse(req.body);
  if (!parsed.success || !validBody(parsed.data)) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const payload = toPayload(parsed.data);
  const hash = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  const db = req.admin!;
  const { data, error } = await db.rpc("create_customer_return", {
    p_payload: payload,
    p_request_key: `${req.user!.id}:${idem.key}`,
    p_payload_hash: hash,
    p_actor: req.user!.id,
  });
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to record a return" });
    return;
  }
  const ret = (data ?? {}) as Record<string, unknown>;
  if (ret.replayed !== true) {
    writeAudit({
      admin: db,
      req,
      actorId: req.user!.id,
      action: "create_customer_return",
      entityType: "customer_return",
      entityId: String(ret.id),
      details: { source: parsed.data.source, status: ret.status, refund_total: ret.refund_total },
    });
  }
  res.status(201).json(ret);
});

type ReturnSearchFilter =
  | { kind: "or"; value: string }
  | { kind: "orderHex"; hex: string };

async function resolveReturnSearchFilter(
  admin: NonNullable<Request["admin"]>,
  searchTerm: string,
): Promise<{ ok: true; filter: ReturnSearchFilter | null } | { ok: false; error: unknown }> {
  const cleaned = searchTerm.replace(/^#\s*/, "");
  if (/^\d{1,15}$/.test(cleaned)) {
    const num = Number.parseInt(cleaned, 10);
    if (!Number.isSafeInteger(num) || num <= 0) return { ok: true, filter: null };
    const [salesRes, ordersRes] = await Promise.all([
      admin.from("counter_sales").select("id").eq("sale_number", num).limit(50),
      admin.from("orders").select("id").eq("order_number", num).limit(50),
    ]);
    if (salesRes.error) return { ok: false, error: salesRes.error };
    if (ordersRes.error) return { ok: false, error: ordersRes.error };
    const clauses: string[] = [];
    const saleIds = (salesRes.data ?? []).map((s) => s.id).filter(Boolean);
    if (saleIds.length > 0) clauses.push(`sale_id.in.(${saleIds.join(",")})`);
    const orderIds = (ordersRes.data ?? []).map((o) => o.id).filter(Boolean);
    if (orderIds.length > 0) clauses.push(`order_id.in.(${orderIds.join(",")})`);
    return { ok: true, filter: clauses.length > 0 ? { kind: "or", value: clauses.join(",") } : null };
  }
  if (UUID_RE.test(cleaned)) {
    const id = cleaned.toLowerCase();
    return { ok: true, filter: { kind: "or", value: `order_id.eq.${id},sale_id.eq.${id}` } };
  }
  // Matches order_id only; counter_sales receipt numbers (sale_number) are numeric and handled above.
  if (/^[0-9a-f]{8}$/i.test(cleaned)) {
    return { ok: true, filter: { kind: "orderHex", hex: cleaned.toLowerCase() } };
  }
  return { ok: true, filter: null };
}

router.get("/admin/returns", requireTeam, guard("GET /admin/returns"), async (req: Request, res: Response): Promise<void> => {
  const paging = parsePaginationQuery(req.query);
  if (!paging.ok) {
    res.status(400).json({ error: paging.error });
    return;
  }
  const statusParsed = ListCustomerReturnsQueryParams.shape.status.safeParse(req.query.status);
  if (!statusParsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const { limit, offset, q } = paging.data;
  const searchTerm = q || (typeof req.query.search === "string" ? req.query.search.trim() : "");
  const admin = req.admin!;

  let searchFilter: ReturnSearchFilter | null = null;
  if (searchTerm) {
    const resolved = await resolveReturnSearchFilter(admin, searchTerm);
    if (!resolved.ok) {
      sendDbError(req, res, resolved.error, { logMessage: "Failed to search returns" });
      return;
    }
    if (!resolved.filter) {
      res.json({ items: [], total: 0 });
      return;
    }
    searchFilter = resolved.filter;
  }

  let query = admin
    .from("customer_returns")
    .select("*, counter_sales!customer_returns_sale_id_fkey(sale_number), orders!customer_returns_order_id_fkey(order_number)", { count: "exact" });
  if (statusParsed.data) query = query.eq("status", statusParsed.data);
  // Without refunds.approve a caller sees the returns they recorded (rules §1, #538 §4.3).
  if (!can(req, "refunds.approve")) query = query.eq("created_by", req.user!.id);

  if (searchFilter) {
    if (searchFilter.kind === "or") {
      query = query.or(searchFilter.value);
    } else {
      query = query
        .gte("order_id", `${searchFilter.hex}-0000-0000-0000-000000000000`)
        .lte("order_id", `${searchFilter.hex}-ffff-ffff-ffff-ffffffffffff`);
    }
  }

  const { data, count, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to list returns" });
    return;
  }
  const items = (data ?? []).map(({ counter_sales: sale, orders: order, ...r }) => ({
    ...r,
    sale_number: (sale as { sale_number: number } | null)?.sale_number ?? null,
    // #715: the order's running number, shown as "#1001".
    order_number: (order as { order_number: number } | null)?.order_number ?? null,
  }));
  res.json({ items, total: count ?? 0 });
});

router.get("/admin/returns/:id", requireTeam, guard("GET /admin/returns/:id"), async (req: Request, res: Response): Promise<void> => {
  const id = param(req, "id");
  if (!UUID_RE.test(id)) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  const { data, error } = await req.admin!.rpc("customer_return_json", { p_id: id });
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to load a return" });
    return;
  }
  const ret = data as Record<string, unknown> | null;
  if (!ret || (!can(req, "refunds.approve") && ret.created_by !== req.user!.id)) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  // #349: a waiting till return shows what a new sale must take for it to post as an exchange.
  if (ret.status === "needs_owner" && ret.source === "counter_sale") {
    const needs = await req.admin!.rpc("exchange_needs", { p_return: id });
    if (needs.error) {
      sendDbError(req, res, needs.error, { logMessage: "Failed to load what an exchange needs" });
      return;
    }
    ret.exchange_needs = needs.data;
  }
  res.json(await withLineTitles(req, await withOrderNumber(req, ret)));
});

// #349 (rules §5): an exchange where no money goes out needs no approval. The database checks the new sale.
router.post("/admin/returns/:id/exchange", requireTeam, guard("POST /admin/returns/:id/exchange"), async (req: Request, res: Response): Promise<void> => {
  const id = param(req, "id");
  const parsed = ExchangeCustomerReturnBody.safeParse(req.body);
  if (!parsed.success || !Number.isInteger(parsed.data.sale_number)) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  if (!UUID_RE.test(id)) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  const db = req.admin!;
  const { data, error } = await db.rpc("post_return_by_exchange", {
    p_return: id,
    p_sale_number: parsed.data.sale_number,
    p_actor: req.user!.id,
  });
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to settle a return as an exchange" });
    return;
  }
  writeAudit({
    admin: db,
    req,
    actorId: req.user!.id,
    action: "exchange_customer_return",
    entityType: "customer_return",
    entityId: id,
    details: { sale_number: parsed.data.sale_number },
  });
  res.json(data);
});

async function decide(req: Request, res: Response, reject: boolean): Promise<void> {
  const id = param(req, "id");
  let reason: string | undefined;
  if (reject) {
    const parsed = RejectCustomerReturnBody.safeParse(req.body);
    reason = parsed.success ? parsed.data.reason.trim() : "";
    if (!reason) {
      res.status(400).json({ error: "reject_reason_required" });
      return;
    }
  }
  if (!UUID_RE.test(id)) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  const db = req.admin!;
  const { data, error } = reject
    ? await db.rpc("reject_customer_return", { p_id: id, p_reason: reason!, p_actor: req.user!.id })
    : await db.rpc("approve_customer_return", { p_id: id, p_actor: req.user!.id });
  if (error) {
    sendDbError(req, res, error, { logMessage: `Failed to ${reject ? "reject" : "approve"} a return` });
    return;
  }
  writeAudit({
    admin: db,
    req,
    actorId: req.user!.id,
    action: reject ? "reject_customer_return" : "approve_customer_return",
    entityType: "customer_return",
    entityId: id,
    details: reject ? { reason } : {},
  });
  res.json(data);
}

router.post("/admin/returns/:id/approve", requireTeam, guard("POST /admin/returns/:id/approve"), (req, res) => decide(req, res, false));
router.post("/admin/returns/:id/reject", requireTeam, guard("POST /admin/returns/:id/reject"), (req, res) => decide(req, res, true));

export default router;
