import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { requireStaffOrAdmin } from "../../middlewares/requireStaffOrAdmin";
import { writeAudit } from "../../lib/audit";
import { computeStocktakeVariance } from "../../lib/stocktake-variance";
import { sendDbError } from "../../lib/db-error";
import { escapeIlike, parsePaginationQuery, quotePostgrestValue } from "../../lib/pagination";

const router = Router();

interface PostStocktakeRpcClient {
  rpc(
    fn: "post_stocktake",
    args: { p_stocktake_id: string; p_actor_id: string | undefined },
  ): Promise<{ error: { message: string } | null }>;
}

interface RawStocktakeListRow {
  id: string;
  stocktake_number: string;
  title: string;
  status: "draft" | "posted" | "cancelled";
  is_opening_count: boolean;
  posting_date: string | null;
  transaction_id: string | null;
  created_by: string | null;
  posted_by: string | null;
  posted_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  stocktake_lines?: Array<{ id: string }> | null;
}

interface RawStocktakeLineRow {
  id: string;
  stocktake_id: string;
  variant_id: string;
  counter_id: string;
  counted_quantity: number | string;
  location_note: string | null;
  created_at: string;
  updated_at: string;
  users?: { full_name?: string | null } | null;
}

interface RawVariantTitleRow {
  id: string;
  sku: string | null;
  products?: {
    product_translations?: Array<{ lang_code: string; title: string }> | null;
  } | null;
}

const createStocktakeSchema = z.object({
  title: z.string().trim().min(1, "Title is required"),
  notes: z.string().nullable().optional(),
  is_opening_count: z.boolean().optional(),
  posting_date: z.string().nullable().optional(),
});

const updateStocktakeSchema = z.object({
  title: z.string().trim().min(1, "Title cannot be empty").optional(),
  notes: z.string().nullable().optional(),
  posting_date: z.string().nullable().optional(),
});

const resolveConflictSchema = z.object({
  variant_id: z.string().uuid(),
  resolution_type: z.enum(["sum", "override"]),
  chosen_line_id: z.string().uuid().nullable().optional(),
  resolved_quantity: z.number().finite().min(0).optional(),
});

const openingCostsSchema = z.object({
  costs: z.array(
    z.object({
      variant_id: z.string().uuid(),
      opening_unit_cost: z.number().finite().min(0),
    }),
  ),
});

function paramId(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? (raw[0] ?? "") : (raw ?? "");
}

function pickProductTitle(v: RawVariantTitleRow | undefined): string | null {
  const translations = v?.products?.product_translations ?? [];
  return translations.find((t) => t.lang_code === "az")?.title ?? translations[0]?.title ?? null;
}

// ─── 1. List Stocktakes ───────────────────────────────────────────────────────
router.get("/admin/stocktakes", requireStaffOrAdmin, async (req: Request, res: Response): Promise<void> => {
  const parsed = parsePaginationQuery(req.query);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const { limit, offset, q } = parsed.data;
  const admin = req.admin!;
  const statusParsed = z.enum(["draft", "posted", "cancelled"]).safeParse(req.query.status);
  const status = statusParsed.success ? statusParsed.data : undefined;
  let query = admin
    .from("stocktakes")
    .select("*, stocktake_lines(count)", { count: "exact" });
  if (status) query = query.eq("status", status);
  if (q) {
    const term = quotePostgrestValue(`%${escapeIlike(q)}%`);
    query = query.or(`stocktake_number.ilike.${term},title.ilike.${term}`);
  }

  const { data: stocktakes, count, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) {
    sendDbError(req, res, error);
    return;
  }

  const rows = (stocktakes ?? []) as unknown as Array<
    Omit<RawStocktakeListRow, "stocktake_lines"> & {
      stocktake_lines?: Array<{ id?: string; count?: number }> | null;
    }
  >;
  const formatted = rows.map(({ stocktake_lines, ...rest }) => {
    const first = stocktake_lines?.[0];
    const totalLines =
      first && typeof first.count === "number" ? first.count : (stocktake_lines?.length ?? 0);
    return {
      ...rest,
      total_lines: totalLines,
    };
  });
  res.json({ stocktakes: formatted, total: count ?? formatted.length });
});

// ─── 2. Create Draft Stocktake ────────────────────────────────────────────────
router.post("/admin/stocktakes", requireStaffOrAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const userRole = req.userRole!;
  const parsed = createStocktakeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Title is required" });
    return;
  }

  const { title, notes, is_opening_count, posting_date } = parsed.data;
  if (is_opening_count && userRole !== "admin") {
    res.status(403).json({ error: "Forbidden: only owners can initiate the opening count" });
    return;
  }

  const stocktakeNumber = `ST-${Date.now().toString().slice(-6)}`;
  const payload = {
    stocktake_number: stocktakeNumber,
    title,
    notes: notes ? notes.trim() || null : null,
    status: "draft" as const,
    is_opening_count: Boolean(is_opening_count),
    created_by: user.id,
    // R2: posting_date owner-writable only
    ...(userRole === "admin" && posting_date ? { posting_date } : {}),
  };

  const { data: st, error } = await admin.from("stocktakes").insert(payload).select().single();
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "create_stocktake",
    entityType: "stocktake",
    entityId: st.id,
    details: { title, is_opening_count: Boolean(is_opening_count), posting_date: payload.posting_date ?? null },
  });
  res.status(201).json(st);
});

// ─── 3. Get Stocktake Details & Lines (Blind to Snapshots) ────────────────────
router.get("/admin/stocktakes/:id", requireStaffOrAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const userRole = req.userRole!;
  const id = paramId(req.params.id);
  const mineOnly = userRole === "staff" || req.query.mine === "1" || req.query.mine === "true";

  const { data: stocktake, error: stErr } = await admin
    .from("stocktakes")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (stErr) {
    sendDbError(req, res, stErr);
    return;
  }
  if (!stocktake) {
    res.status(404).json({ error: "Stocktake not found" });
    return;
  }

  let linesQuery = admin
    .from("stocktake_lines")
    .select(
      "id, stocktake_id, variant_id, counter_id, counted_quantity, location_note, created_at, updated_at, users(full_name)",
    )
    .eq("stocktake_id", id);
  if (mineOnly) {
    linesQuery = linesQuery.eq("counter_id", user.id);
  }
  const { data: rawLines, error: linesErr } = await linesQuery.order("created_at", { ascending: false });

  if (linesErr) {
    sendDbError(req, res, linesErr);
    return;
  }

  const fetchedLines = (rawLines ?? []) as unknown as RawStocktakeLineRow[];
  const lines = mineOnly ? fetchedLines.filter((l) => l.counter_id === user.id) : fetchedLines;
  const variantIds = Array.from(new Set(lines.map((l) => l.variant_id)));
  const { data: rawVariants, error: varErr } =
    variantIds.length > 0
      ? await admin
          .from("product_variants")
          .select("id, sku, products(product_translations(lang_code, title))")
          .in("id", variantIds)
      : { data: [], error: null };

  if (varErr) {
    sendDbError(req, res, varErr);
    return;
  }

  const varMap = new Map<string, RawVariantTitleRow>();
  ((rawVariants ?? []) as unknown as RawVariantTitleRow[]).forEach((v) => varMap.set(v.id, v));

  const safeLines = lines.map((l) => {
    const v = varMap.get(l.variant_id);
    return {
      id: l.id,
      stocktake_id: l.stocktake_id,
      variant_id: l.variant_id,
      counter_id: l.counter_id,
      counted_quantity: Number(l.counted_quantity),
      location_note: l.location_note ?? null,
      created_at: l.created_at,
      updated_at: l.updated_at,
      sku: v?.sku ?? null,
      product_title: pickProductTitle(v),
      counter_name: l.users?.full_name ?? null,
    };
  });

  res.json({ stocktake, lines: safeLines });
});

// ─── 4. Update Header (R2: posting_date owner-only) ──────────────────────────
router.patch("/admin/stocktakes/:id", requireStaffOrAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const userRole = req.userRole!;
  const id = paramId(req.params.id);
  const parsed = updateStocktakeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid stocktake update" });
    return;
  }

  const { title, notes, posting_date } = parsed.data;
  const { data: st, error: stErr } = await admin
    .from("stocktakes")
    .select("status")
    .eq("id", id)
    .maybeSingle();
  if (stErr) {
    sendDbError(req, res, stErr);
    return;
  }
  if (!st) {
    res.status(404).json({ error: "Stocktake not found" });
    return;
  }
  if (st.status !== "draft") {
    res.status(400).json({ error: `Cannot modify a ${st.status} stocktake` });
    return;
  }

  const updates: {
    updated_at: string;
    title?: string;
    notes?: string | null;
    posting_date?: string | null;
  } = { updated_at: new Date().toISOString() };
  if (title !== undefined) updates.title = title;
  if (notes !== undefined) updates.notes = notes ? notes.trim() || null : null;
  if (posting_date !== undefined) {
    if (userRole !== "admin") {
      res.status(403).json({ error: "Forbidden: posting_date is owner-writable only" });
      return;
    }
    updates.posting_date = posting_date;
  }

  const { data: updated, error } = await admin
    .from("stocktakes")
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
    res.status(404).json({ error: "Draft stocktake not found" });
    return;
  }
  if (req.user?.id) {
    writeAudit({
      admin,
      req,
      actorId: req.user.id,
      action: "update_stocktake",
      entityType: "stocktake",
      entityId: id,
      details: updates,
    });
  }
  res.json(updated);
});

// ─── 5. Discard Draft Stocktake ───────────────────────────────────────────────
router.delete("/admin/stocktakes/:id", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const id = paramId(req.params.id);

  const { data: cur, error: curErr } = await admin
    .from("stocktakes")
    .select("status")
    .eq("id", id)
    .maybeSingle();
  if (curErr) {
    sendDbError(req, res, curErr);
    return;
  }
  if (!cur) {
    res.status(404).json({ error: "Stocktake not found" });
    return;
  }
  if (cur.status !== "draft") {
    res.status(409).json({ error: "Only draft stocktakes can be discarded" });
    return;
  }

  const { data: deleted, error } = await admin
    .from("stocktakes")
    .delete()
    .eq("id", id)
    .eq("status", "draft")
    .select("id");
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  if (!deleted || deleted.length === 0) {
    res.status(409).json({ error: "Only draft stocktakes can be discarded" });
    return;
  }

  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "delete_stocktake",
    entityType: "stocktake",
    entityId: id,
    details: {},
  });
  res.json({ success: true });
});

// ─── 6. Variance Review & Shrinkage Report (Owner-Only) ──────────────────────
router.get("/admin/stocktakes/:id/variance", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const id = paramId(req.params.id);
  try {
    const report = await computeStocktakeVariance(admin, id);
    res.json(report);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "";
    if (/not found/i.test(message)) {
      res.status(404).json({ error: "Stocktake not found" });
      return;
    }
    sendDbError(req, res, err, { logMessage: "Failed to compute stocktake variance" });
  }
});

// ─── 7. Resolve Multi-Counter Duplicate Scans (Owner-Only) ────────────────────
router.post("/admin/stocktakes/:id/resolve", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const id = paramId(req.params.id);
  const parsed = resolveConflictSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid resolution payload" });
    return;
  }

  const { variant_id, resolution_type, chosen_line_id } = parsed.data;

  const { data: st, error: stErr } = await admin
    .from("stocktakes")
    .select("status")
    .eq("id", id)
    .maybeSingle();
  if (stErr) {
    sendDbError(req, res, stErr);
    return;
  }
  if (!st) {
    res.status(404).json({ error: "Stocktake not found" });
    return;
  }
  if (st.status !== "draft") {
    res.status(400).json({ error: `Cannot resolve conflicts on a ${st.status} stocktake` });
    return;
  }

  let overrideQuantity: number | null = null;
  if (resolution_type === "override") {
    if (!chosen_line_id) {
      res.status(400).json({ error: "chosen_line_id is required for override resolution" });
      return;
    }
    const { data: chosenLine, error: chosenErr } = await admin
      .from("stocktake_lines")
      .select("id, counted_quantity")
      .eq("id", chosen_line_id)
      .eq("stocktake_id", id)
      .eq("variant_id", variant_id)
      .maybeSingle();
    if (chosenErr) {
      sendDbError(req, res, chosenErr);
      return;
    }
    if (!chosenLine) {
      res.status(400).json({ error: "Chosen line does not belong to this stocktake and variant" });
      return;
    }
    overrideQuantity = Number(chosenLine.counted_quantity);
  }

  const { data: lines, error: linesErr } = await admin
    .from("stocktake_lines")
    .select("counted_quantity, created_at, updated_at")
    .eq("stocktake_id", id)
    .eq("variant_id", variant_id);

  if (linesErr) {
    sendDbError(req, res, linesErr);
    return;
  }
  if (!lines || lines.length === 0) {
    res.status(400).json({ error: "No count lines found for this variant in the stocktake" });
    return;
  }

  const serverResolvedQuantity =
    resolution_type === "override"
      ? overrideQuantity!
      : lines.reduce((sum, l) => sum + Number(l.counted_quantity), 0);

  const resolvedLineCount = lines.length;
  const resolvedLatestLineAt = new Date(
    Math.max(
      ...lines.map((l) =>
        Math.max(
          new Date(l.created_at).getTime(),
          new Date(l.updated_at || l.created_at).getTime(),
        ),
      ),
    ),
  ).toISOString();

  const { error } = await admin.from("stocktake_resolutions").upsert({
    stocktake_id: id,
    variant_id,
    resolution_type,
    chosen_line_id: resolution_type === "override" ? (chosen_line_id ?? null) : null,
    resolved_quantity: serverResolvedQuantity,
    resolved_line_count: resolvedLineCount,
    resolved_latest_line_at: resolvedLatestLineAt,
    resolved_by: user.id,
    resolved_at: new Date().toISOString(),
  });
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "resolve_stocktake_conflict",
    entityType: "stocktake",
    entityId: id,
    details: {
      variant_id,
      resolution_type,
      chosen_line_id: resolution_type === "override" ? chosen_line_id : null,
      resolved_quantity: serverResolvedQuantity,
    },
  });
  res.json({ success: true, resolved_quantity: serverResolvedQuantity });
});

// ─── 8. Set Opening Costs (Owner-Only) ────────────────────────────────────────
router.post("/admin/stocktakes/:id/opening-costs", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const id = paramId(req.params.id);
  const parsed = openingCostsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message ?? "costs array with valid non-negative opening_unit_cost is required",
    });
    return;
  }

  const { data: st, error: stErr } = await admin
    .from("stocktakes")
    .select("status, is_opening_count")
    .eq("id", id)
    .maybeSingle();
  if (stErr) {
    sendDbError(req, res, stErr);
    return;
  }
  if (!st) {
    res.status(404).json({ error: "Stocktake not found" });
    return;
  }
  if (st.status !== "draft") {
    res.status(400).json({ error: `Cannot set opening costs on a ${st.status} stocktake` });
    return;
  }
  if (!st.is_opening_count) {
    res.status(400).json({ error: "Opening costs apply only to opening counts" });
    return;
  }

  if (parsed.data.costs.length === 0) {
    res.json({ success: true, count: 0 });
    return;
  }

  const { data: countedLines, error: linesErr } = await admin
    .from("stocktake_lines")
    .select("variant_id")
    .eq("stocktake_id", id);
  if (linesErr) {
    sendDbError(req, res, linesErr);
    return;
  }
  const countedVariantIds = new Set((countedLines ?? []).map((l) => l.variant_id));
  const uncounted = parsed.data.costs.filter((c) => !countedVariantIds.has(c.variant_id));
  if (uncounted.length > 0) {
    res.status(400).json({
      error: `Cannot set opening cost for uncounted variant(s): ${uncounted.map((u) => u.variant_id).join(", ")}`,
    });
    return;
  }

  const rows = parsed.data.costs.map((c) => ({
    stocktake_id: id,
    variant_id: c.variant_id,
    opening_unit_cost: c.opening_unit_cost,
  }));

  const { error } = await admin.from("stocktake_opening_costs").upsert(rows, {
    onConflict: "stocktake_id,variant_id",
  });
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  if (req.user?.id) {
    writeAudit({
      admin,
      req,
      actorId: req.user.id,
      action: "set_stocktake_opening_costs",
      entityType: "stocktake",
      entityId: id,
      details: { count: rows.length, variant_ids: rows.map((r) => r.variant_id) },
    });
  }
  res.json({ success: true, count: rows.length });
});

// ─── 9. Atomically Post Stocktake (Owner-Only) ───────────────────────────────
router.post("/admin/stocktakes/:id/post", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const id = paramId(req.params.id);

  const rpcClient = admin as unknown as PostStocktakeRpcClient;
  const { error } = await rpcClient.rpc("post_stocktake", {
    p_stocktake_id: id,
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
    action: "post_stocktake",
    entityType: "stocktake",
    entityId: id,
    details: {},
  });
  res.json({ success: true });
});

export default router;
