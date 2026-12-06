import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { requireStaffOrAdmin } from "../../middlewares/requireStaffOrAdmin";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";
import { escapeIlike, parsePaginationQuery, quotePostgrestValue } from "../../lib/pagination";

const router = Router();

interface ReceiptsRpcClient {
  rpc(
    fn: "post_goods_receipt",
    args: { p_receipt_id: string; p_actor_id: string | undefined },
  ): Promise<{ error: { message: string } | null }>;
  rpc(
    fn: "reverse_goods_receipt",
    args: { p_receipt_id: string; p_actor_id: string | undefined; p_reason: string },
  ): Promise<{ error: { message: string } | null }>;
}

interface RawReceiptListRow {
  id: string;
  receipt_number: string;
  posting_date: string;
  reference_note: string | null;
  note: string | null;
  status: "draft" | "posted" | "reversed";
  transaction_id: string | null;
  created_at: string;
  updated_at: string;
  suppliers?: { id: string; name: string } | null;
  goods_receipt_lines?: Array<{ id: string; quantity: number | string }> | null;
}

interface RawReceiptDetailLine {
  id: string;
  receipt_id: string;
  variant_id: string;
  quantity: number | string;
  sort_order: number;
  created_at: string;
  product_variants?: {
    id: string;
    sku: string | null;
    price: number | string;
    unit_of_measure: string | null;
    products?: {
      id: string;
      product_translations?: Array<{ lang_code: string; title: string }> | null;
    } | null;
  } | null;
}

interface RawReceiptDetailRow {
  id: string;
  receipt_number: string;
  supplier_id: string | null;
  posting_date: string;
  reference_note: string | null;
  note: string | null;
  status: "draft" | "posted" | "reversed";
  transaction_id: string | null;
  created_at: string;
  updated_at: string;
  suppliers?: { id: string; name: string } | null;
  goods_receipt_lines?: RawReceiptDetailLine[] | null;
}

const createReceiptSchema = z.object({
  supplier_id: z.string().uuid().nullable().optional(),
  posting_date: z.string().nullable().optional(),
  reference_note: z.string().nullable().optional(),
  note: z.string().nullable().optional(),
  additional_costs: z.number().finite().min(0).nullable().optional(),
});

const updateReceiptSchema = z.object({
  supplier_id: z.string().uuid().nullable().optional(),
  posting_date: z.string().nullable().optional(),
  reference_note: z.string().nullable().optional(),
  note: z.string().nullable().optional(),
  additional_costs: z.number().finite().min(0).nullable().optional(),
});

const reverseReceiptSchema = z.object({
  reason: z.string().optional(),
});

function paramId(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? (raw[0] ?? "") : (raw ?? "");
}

function pickProductTitle(
  translations: Array<{ lang_code: string; title: string }> | null | undefined,
  sku: string | null | undefined,
): string {
  const list = translations ?? [];
  return list.find((t) => t.lang_code === "az")?.title ?? list[0]?.title ?? sku ?? "Product";
}

// ─── 1. List Receipts ────────────────────────────────────────────────────────
router.get("/admin/receipts", requireStaffOrAdmin, async (req: Request, res: Response): Promise<void> => {
  const parsed = parsePaginationQuery(req.query);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const { limit, offset, q } = parsed.data;
  const admin = req.admin!;
  const userRole = req.userRole!;
  const statusParsed = z.enum(["draft", "posted", "reversed"]).safeParse(req.query.status);
  const status = statusParsed.success ? statusParsed.data : undefined;

  let query = admin
    .from("goods_receipts")
    .select(
      `
      id, receipt_number, posting_date, reference_note, note, status, transaction_id, created_at, updated_at,
      suppliers (id, name),
      goods_receipt_lines (id, quantity)
    `,
      { count: "exact" },
    );

  if (status) query = query.eq("status", status);
  if (q) {
    const escapedPattern = `%${escapeIlike(q)}%`;
    const quoted = quotePostgrestValue(escapedPattern);
    const { data: supHits } = await admin.from("suppliers").select("id").ilike("name", escapedPattern).limit(100);
    const clauses = [
      `receipt_number.ilike.${quoted}`,
      `reference_note.ilike.${quoted}`,
      `note.ilike.${quoted}`,
    ];
    const supIds = (supHits ?? []).map((s) => s.id).filter(Boolean);
    if (supIds.length > 0) {
      clauses.push(`supplier_id.in.(${supIds.join(",")})`);
    }
    query = query.or(clauses.join(","));
  }
  const { data: rawReceipts, count, error } = await query
    .order("posting_date", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) {
    sendDbError(req, res, error);
    return;
  }

  const receipts = (rawReceipts ?? []) as unknown as RawReceiptListRow[];
  const costsMap = new Map<string, number>();
  const additionalCostsMap = new Map<string, number>();

  if (userRole === "admin" && receipts.length > 0) {
    const ids = receipts.map((r) => r.id);
    const { data: addlCosts, error: addlErr } = await admin
      .from("goods_receipt_costs")
      .select("receipt_id, additional_costs")
      .in("receipt_id", ids);
    if (addlErr) {
      sendDbError(req, res, addlErr);
      return;
    }
    (addlCosts ?? []).forEach((c) =>
      additionalCostsMap.set(c.receipt_id, Number(c.additional_costs ?? 0)),
    );

    const allLineIds = receipts.flatMap((r) => (r.goods_receipt_lines ?? []).map((l) => l.id));
    if (allLineIds.length > 0) {
      const { data: lineCosts, error: lineCostErr } = await admin
        .from("goods_receipt_line_costs")
        .select("line_id, unit_cost")
        .in("line_id", allLineIds);
      if (lineCostErr) {
        sendDbError(req, res, lineCostErr);
        return;
      }
      (lineCosts ?? []).forEach((lc) => costsMap.set(lc.line_id, Number(lc.unit_cost ?? 0)));
    }
  }

  const results = receipts.map((r) => {
    const lines = r.goods_receipt_lines ?? [];
    const totalQty = lines.reduce((sum, l) => sum + Number(l.quantity ?? 0), 0);
    let totalCost: number | null = null;
    if (userRole === "admin") {
      const lineCostSum = lines.reduce(
        (sum, l) => sum + Number(l.quantity ?? 0) * (costsMap.get(l.id) ?? 0),
        0,
      );
      totalCost = Number((lineCostSum + (additionalCostsMap.get(r.id) ?? 0)).toFixed(2));
    }
    return {
      id: r.id,
      receipt_number: r.receipt_number,
      supplier_id: r.suppliers?.id ?? null,
      supplier_name: r.suppliers?.name ?? null,
      posting_date: r.posting_date,
      reference_note: r.reference_note,
      note: r.note,
      status: r.status,
      transaction_id: r.transaction_id,
      total_quantity: totalQty,
      ...(userRole === "admin"
        ? { total_cost: totalCost, additional_costs: additionalCostsMap.get(r.id) ?? 0 }
        : {}),
      created_at: r.created_at,
      updated_at: r.updated_at,
    };
  });

  res.json({ items: results, total: count ?? results.length });
});

// ─── 2. Create Draft Receipt ──────────────────────────────────────────────────
router.post("/admin/receipts", requireStaffOrAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const userRole = req.userRole!;
  const parsed = createReceiptSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid receipt payload" });
    return;
  }

  const { supplier_id, posting_date, reference_note, note, additional_costs } = parsed.data;

  const receiptNumber = `GR-${Date.now().toString(36).toUpperCase()}`;
  const { data: receipt, error } = await admin
    .from("goods_receipts")
    .insert({
      receipt_number: receiptNumber,
      supplier_id: supplier_id || null,
      posting_date: posting_date || new Date().toISOString(),
      reference_note: reference_note ? reference_note.trim() || null : null,
      note: note ? note.trim() || null : null,
      status: "draft",
      created_by: user.id,
    })
    .select("id, receipt_number, supplier_id, posting_date, reference_note, note, status, created_at, updated_at")
    .single();

  if (error || !receipt) {
    sendDbError(req, res, error ?? new Error("Failed to create goods receipt"));
    return;
  }

  if (userRole === "admin" && typeof additional_costs === "number") {
    const { error: costErr } = await admin
      .from("goods_receipt_costs")
      .insert({ receipt_id: receipt.id, additional_costs });
    if (costErr) {
      await admin.from("goods_receipts").delete().eq("id", receipt.id);
      if (costErr.code) {
        sendDbError(req, res, costErr);
        return;
      }
      req.log?.error?.({ err: costErr }, "Failed to insert goods receipt costs");
      res.status(400).json({ error: "invalid_input" });
      return;
    }
  }

  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "create_goods_receipt",
    entityType: "goods_receipt",
    entityId: receipt.id,
    details: parsed.data,
  });
  res.status(201).json({
    ...receipt,
    ...(userRole === "admin" ? { additional_costs: additional_costs ?? 0 } : {}),
  });
});

// ─── 3. Get Receipt Detail with Lines ─────────────────────────────────────────
router.get("/admin/receipts/:id", requireStaffOrAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const userRole = req.userRole!;
  const id = paramId(req.params.id);

  const { data: rawReceipt, error } = await admin
    .from("goods_receipts")
    .select(`
      id, receipt_number, supplier_id, posting_date, reference_note, note, status, transaction_id, created_at, updated_at,
      suppliers (id, name),
      goods_receipt_lines (
        id, receipt_id, variant_id, quantity, sort_order, created_at,
        product_variants (
          id, sku, price, unit_of_measure,
          products (id, product_translations (lang_code, title))
        )
      )
    `)
    .eq("id", id)
    .maybeSingle();

  if (error) {
    sendDbError(req, res, error);
    return;
  }
  const receipt = rawReceipt as unknown as RawReceiptDetailRow | null;
  if (!receipt) {
    res.status(404).json({ error: "Goods receipt not found" });
    return;
  }

  let addlCosts = 0;
  const lineCostsMap = new Map<string, number>();

  if (userRole === "admin") {
    const { data: ac, error: acErr } = await admin
      .from("goods_receipt_costs")
      .select("additional_costs")
      .eq("receipt_id", id)
      .maybeSingle();
    if (acErr) {
      sendDbError(req, res, acErr);
      return;
    }
    if (ac?.additional_costs != null) addlCosts = Number(ac.additional_costs);

    const lineIds = (receipt.goods_receipt_lines ?? []).map((l) => l.id);
    if (lineIds.length > 0) {
      const { data: lcs, error: lcErr } = await admin
        .from("goods_receipt_line_costs")
        .select("line_id, unit_cost")
        .in("line_id", lineIds);
      if (lcErr) {
        sendDbError(req, res, lcErr);
        return;
      }
      (lcs ?? []).forEach((lc) => lineCostsMap.set(lc.line_id, Number(lc.unit_cost)));
    }
  }

  let totalQty = 0;
  let totalCostSum = 0;

  const lines = (receipt.goods_receipt_lines ?? [])
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((l) => {
      const pv = l.product_variants;
      const prod = pv?.products;
      const title = pickProductTitle(prod?.product_translations, pv?.sku);
      const qty = Number(l.quantity);
      totalQty += qty;

      const unitCost = userRole === "admin" ? (lineCostsMap.get(l.id) ?? null) : null;
      const lineTotalCost = unitCost != null ? Number((qty * unitCost).toFixed(2)) : null;
      if (lineTotalCost != null) totalCostSum += lineTotalCost;

      return {
        id: l.id,
        receipt_id: l.receipt_id,
        variant_id: l.variant_id,
        sku: pv?.sku ?? null,
        unit_of_measure: pv?.unit_of_measure ?? "pcs",
        product_title: title,
        quantity: qty,
        sort_order: l.sort_order,
        ...(userRole === "admin" ? { unit_cost: unitCost, total_cost: lineTotalCost } : {}),
        created_at: l.created_at,
      };
    });

  res.json({
    id: receipt.id,
    receipt_number: receipt.receipt_number,
    supplier_id: receipt.suppliers?.id ?? receipt.supplier_id ?? null,
    supplier_name: receipt.suppliers?.name ?? null,
    posting_date: receipt.posting_date,
    reference_note: receipt.reference_note,
    note: receipt.note,
    status: receipt.status,
    transaction_id: receipt.transaction_id,
    total_quantity: totalQty,
    ...(userRole === "admin"
      ? { total_cost: Number((totalCostSum + addlCosts).toFixed(2)), additional_costs: addlCosts }
      : {}),
    lines,
    created_at: receipt.created_at,
    updated_at: receipt.updated_at,
  });
});

// ─── 4. Update Draft Header ──────────────────────────────────────────────────
router.patch("/admin/receipts/:id", requireStaffOrAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const userRole = req.userRole!;
  const id = paramId(req.params.id);
  const parsed = updateReceiptSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid receipt update" });
    return;
  }

  const { supplier_id, posting_date, reference_note, note, additional_costs } = parsed.data;

  const { data: cur, error: curErr } = await admin
    .from("goods_receipts")
    .select("status")
    .eq("id", id)
    .maybeSingle();
  if (curErr) {
    sendDbError(req, res, curErr);
    return;
  }
  if (!cur) {
    res.status(404).json({ error: "Goods receipt not found" });
    return;
  }
  if (cur.status !== "draft") {
    res.status(400).json({ error: "Only draft receipts can be modified" });
    return;
  }

  const updates: {
    updated_at: string;
    supplier_id?: string | null;
    posting_date?: string;
    reference_note?: string | null;
    note?: string | null;
  } = { updated_at: new Date().toISOString() };
  if (supplier_id !== undefined) updates.supplier_id = supplier_id || null;
  if (posting_date) updates.posting_date = posting_date;
  if (reference_note !== undefined) updates.reference_note = reference_note ? reference_note.trim() || null : null;
  if (note !== undefined) updates.note = note ? note.trim() || null : null;

  const { data: updated, error } = await admin
    .from("goods_receipts")
    .update(updates)
    .eq("id", id)
    .eq("status", "draft")
    .select()
    .maybeSingle();
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  if (!updated) {
    res.status(404).json({ error: "Draft receipt not found" });
    return;
  }

  if (userRole === "admin" && additional_costs !== undefined) {
    const costValue = additional_costs ?? 0;
    const { error: costErr } = await admin
      .from("goods_receipt_costs")
      .upsert({ receipt_id: id, additional_costs: costValue }, { onConflict: "receipt_id" });
    if (costErr) {
      sendDbError(req, res, costErr);
      return;
    }
  }

  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "update_goods_receipt",
    entityType: "goods_receipt",
    entityId: id,
    details: { ...updates, ...(userRole === "admin" && additional_costs !== undefined ? { additional_costs } : {}) },
  });
  res.json({
    ...updated,
    ...(userRole === "admin" && additional_costs !== undefined ? { additional_costs: additional_costs ?? 0 } : {}),
  });
});

// ─── 5. Delete Draft Receipt ─────────────────────────────────────────────────
router.delete("/admin/receipts/:id", requireStaffOrAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const id = paramId(req.params.id);

  const { data: cur, error: curErr } = await admin
    .from("goods_receipts")
    .select("status")
    .eq("id", id)
    .maybeSingle();
  if (curErr) {
    sendDbError(req, res, curErr);
    return;
  }
  if (!cur) {
    res.status(404).json({ error: "Goods receipt not found" });
    return;
  }
  if (cur.status !== "draft") {
    res.status(400).json({ error: "Only draft receipts can be discarded" });
    return;
  }

  const { data: deleted, error } = await admin
    .from("goods_receipts")
    .delete()
    .eq("id", id)
    .eq("status", "draft")
    .select("id");
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  if (!deleted || deleted.length === 0) {
    res.status(404).json({ error: "Draft receipt not found" });
    return;
  }

  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "delete_goods_receipt",
    entityType: "goods_receipt",
    entityId: id,
    details: {},
  });
  res.json({ success: true });
});

// ─── 6. Post Goods Receipt (Admin Only) ───────────────────────────────────────
router.post("/admin/receipts/:id/post", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const id = paramId(req.params.id);

  const rpcClient = admin as unknown as ReceiptsRpcClient;
  const { error } = await rpcClient.rpc("post_goods_receipt", {
    p_receipt_id: id,
    p_actor_id: user.id,
  });

  if (error) {
    sendDbError(req, res, error);
    return;
  }

  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "post_goods_receipt",
    entityType: "goods_receipt",
    entityId: id,
    details: {},
  });
  res.json({ success: true });
});

// ─── 7. Reverse Goods Receipt (Admin Only) ──────────────────────────────────
router.post("/admin/receipts/:id/reverse", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const id = paramId(req.params.id);
  const parsed = reverseReceiptSchema.safeParse(req.body ?? {});
  const reason = parsed.success && parsed.data.reason?.trim()
    ? parsed.data.reason.trim()
    : "Clerical error correction";

  const rpcClient = admin as unknown as ReceiptsRpcClient;
  const { error } = await rpcClient.rpc("reverse_goods_receipt", {
    p_receipt_id: id,
    p_actor_id: user.id,
    p_reason: reason,
  });

  if (error) {
    sendDbError(req, res, error);
    return;
  }

  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "reverse_goods_receipt",
    entityType: "goods_receipt",
    entityId: id,
    details: { reason },
  });
  res.json({ success: true });
});

export default router;
