import type { Request, Response } from "express";
import { z } from "zod";
import { requireTeam, guard, can } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";
import { escapeIlike, parsePaginationQuery, quotePostgrestValue } from "../../lib/pagination";
import { router, RawReceiptListRow, createReceiptSchema } from "./receipts-shared";

// ─── 1. List Receipts ────────────────────────────────────────────────────────
router.get("/admin/receipts", requireTeam, guard("GET /admin/receipts"), async (req: Request, res: Response): Promise<void> => {
  const parsed = parsePaginationQuery(req.query);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const { limit, offset, q } = parsed.data;
  const admin = req.admin!;
  const seesCost = can(req, "money.view"); // #538 §9.2: costs need money.view
  const statusParsed = z.enum(["draft", "posted", "reversed"]).safeParse(req.query.status);
  const status = statusParsed.success ? statusParsed.data : undefined;

  let query = admin
    .from("goods_receipts")
    .select(
      `
      id, receipt_number, posting_date, reference_note, note, status, transaction_id, created_at, updated_at,
      suppliers (id, name)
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
  const ids = receipts.map((r) => r.id);
  const none = Promise.resolve({ data: null, error: null });
  // Counted and added up in the database: line ids in the address would grow with the invoices on the page.
  const [totals, extra] = await Promise.all([
    ids.length > 0 ? admin.rpc("goods_receipt_totals", { p_receipt_ids: ids }) : none,
    seesCost && ids.length > 0
      ? admin.from("goods_receipt_costs").select("receipt_id, additional_costs").in("receipt_id", ids)
      : none,
  ]);
  const failed = totals.error ?? extra.error;
  if (failed) {
    sendDbError(req, res, failed);
    return;
  }
  const totalsOf = new Map(totals.data?.map((row) => [row.receipt_id, row]));
  const extraOf = new Map(extra.data?.map((row) => [row.receipt_id, Number(row.additional_costs ?? 0)]));

  const results = receipts.map((r) => {
    const lines = totalsOf.get(r.id);
    const additionalCosts = extraOf.get(r.id) ?? 0;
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
      line_count: Number(lines?.line_count ?? 0),
      total_quantity: Number(lines?.total_quantity ?? 0),
      ...(seesCost
        ? { total_cost: Number((Number(lines?.lines_cost ?? 0) + additionalCosts).toFixed(2)), additional_costs: additionalCosts }
        : {}),
      created_at: r.created_at,
      updated_at: r.updated_at,
    };
  });

  res.json({ items: results, total: count ?? results.length });
});

// ─── 2. Create Draft Receipt ──────────────────────────────────────────────────
router.post("/admin/receipts", requireTeam, guard("POST /admin/receipts"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const seesCost = can(req, "money.view"); // #538 §9.2: costs need money.view
  const parsed = createReceiptSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid receipt payload" });
    return;
  }

  const { supplier_id, posting_date, reference_note, note, additional_costs } = parsed.data;

  // The database gives the number (GR-2026-0005).
  const { data: receipt, error } = await admin
    .from("goods_receipts")
    .insert({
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

  if (seesCost && typeof additional_costs === "number") {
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
    ...(seesCost ? { additional_costs: additional_costs ?? 0 } : {}),
  });
});
