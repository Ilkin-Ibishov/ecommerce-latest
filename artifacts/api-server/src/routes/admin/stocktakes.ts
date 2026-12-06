import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { requireStaffOrAdmin } from "../../middlewares/requireStaffOrAdmin";
import { writeAudit } from "../../lib/audit";
import { computeStocktakeVariance } from "../../lib/stocktake-variance";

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
  resolved_quantity: z.number().finite().min(0),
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
  const admin = req.admin!;
  const statusParsed = z.enum(["draft", "posted", "cancelled"]).safeParse(req.query.status);
  const status = statusParsed.success ? statusParsed.data : undefined;
  let query = admin
    .from("stocktakes")
    .select("*, stocktake_lines(id)")
    .order("created_at", { ascending: false });
  if (status) query = query.eq("status", status);

  const { data: stocktakes, error } = await query;
  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }

  const rows = (stocktakes ?? []) as unknown as RawStocktakeListRow[];
  const formatted = rows.map(({ stocktake_lines, ...rest }) => ({
    ...rest,
    total_lines: stocktake_lines?.length ?? 0,
  }));
  res.json({ stocktakes: formatted });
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
    res.status(400).json({ error: error.message });
    return;
  }
  res.status(201).json(st);
});

// ─── 3. Get Stocktake Details & Lines (Blind to Snapshots) ────────────────────
router.get("/admin/stocktakes/:id", requireStaffOrAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const id = paramId(req.params.id);

  const { data: stocktake, error: stErr } = await admin
    .from("stocktakes")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (stErr) {
    res.status(500).json({ error: stErr.message });
    return;
  }
  if (!stocktake) {
    res.status(404).json({ error: "Stocktake not found" });
    return;
  }

  const { data: rawLines, error: linesErr } = await admin
    .from("stocktake_lines")
    .select(
      "id, stocktake_id, variant_id, counter_id, counted_quantity, location_note, created_at, updated_at, users(full_name)",
    )
    .eq("stocktake_id", id)
    .order("created_at", { ascending: false });

  if (linesErr) {
    res.status(500).json({ error: linesErr.message });
    return;
  }

  const lines = (rawLines ?? []) as unknown as RawStocktakeLineRow[];
  const variantIds = Array.from(new Set(lines.map((l) => l.variant_id)));
  const { data: rawVariants, error: varErr } =
    variantIds.length > 0
      ? await admin
          .from("product_variants")
          .select("id, sku, products(product_translations(lang_code, title))")
          .in("id", variantIds)
      : { data: [], error: null };

  if (varErr) {
    res.status(500).json({ error: varErr.message });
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
    res.status(500).json({ error: stErr.message });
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
    res.status(400).json({ error: error.message });
    return;
  }
  if (!updated) {
    res.status(404).json({ error: "Draft stocktake not found" });
    return;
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
    res.status(500).json({ error: curErr.message });
    return;
  }
  if (!cur) {
    res.status(404).json({ error: "Stocktake not found" });
    return;
  }
  if (cur.status !== "draft") {
    res.status(400).json({ error: "Only draft stocktakes can be discarded" });
    return;
  }

  const { data: deleted, error } = await admin
    .from("stocktakes")
    .delete()
    .eq("id", id)
    .eq("status", "draft")
    .select("id");
  if (error) {
    res.status(400).json({ error: error.message });
    return;
  }
  if (!deleted || deleted.length === 0) {
    res.status(404).json({ error: "Draft stocktake not found" });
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
    const message = err instanceof Error ? err.message : "Failed to compute stocktake variance";
    const status = /not found/i.test(message) ? 404 : 500;
    res.status(status).json({ error: message });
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

  const { variant_id, resolution_type, chosen_line_id, resolved_quantity } = parsed.data;

  const { data: st, error: stErr } = await admin
    .from("stocktakes")
    .select("status")
    .eq("id", id)
    .maybeSingle();
  if (stErr) {
    res.status(500).json({ error: stErr.message });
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

  if (chosen_line_id) {
    const { data: chosenLine, error: chosenErr } = await admin
      .from("stocktake_lines")
      .select("id")
      .eq("id", chosen_line_id)
      .eq("stocktake_id", id)
      .eq("variant_id", variant_id)
      .maybeSingle();
    if (chosenErr) {
      res.status(500).json({ error: chosenErr.message });
      return;
    }
    if (!chosenLine) {
      res.status(400).json({ error: "Chosen line does not belong to this stocktake and variant" });
      return;
    }
  }

  const { data: lines, error: linesErr } = await admin
    .from("stocktake_lines")
    .select("created_at, updated_at")
    .eq("stocktake_id", id)
    .eq("variant_id", variant_id);

  if (linesErr) {
    res.status(400).json({ error: linesErr.message });
    return;
  }

  const resolvedLineCount = (lines ?? []).length;
  const resolvedLatestLineAt =
    lines && lines.length > 0
      ? new Date(
          Math.max(
            ...lines.map((l) =>
              Math.max(
                new Date(l.created_at).getTime(),
                new Date(l.updated_at || l.created_at).getTime(),
              ),
            ),
          ),
        ).toISOString()
      : new Date().toISOString();

  const { error } = await admin.from("stocktake_resolutions").upsert({
    stocktake_id: id,
    variant_id,
    resolution_type,
    chosen_line_id: chosen_line_id ?? null,
    resolved_quantity,
    resolved_line_count: resolvedLineCount,
    resolved_latest_line_at: resolvedLatestLineAt,
    resolved_by: user.id,
    resolved_at: new Date().toISOString(),
  });
  if (error) {
    res.status(400).json({ error: error.message });
    return;
  }
  res.json({ success: true });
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
    res.status(500).json({ error: stErr.message });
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
    res.status(500).json({ error: linesErr.message });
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
    res.status(400).json({ error: error.message });
    return;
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
    res.status(400).json({ error: error.message });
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
