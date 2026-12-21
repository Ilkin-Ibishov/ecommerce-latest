import type { Request, Response } from "express";
import { z } from "zod";
import { requireTeam, guard, can } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";
import { escapeIlike, parsePaginationQuery, quotePostgrestValue } from "../../lib/pagination";
import {
  router,
  RawStocktakeListRow,
  RawStocktakeLineRow,
  RawVariantTitleRow,
  createStocktakeSchema,
  postingDateProbe,
  paramId,
  pickProductTitle,
} from "./stocktakes-shared";

// ─── 1. List Stocktakes ───────────────────────────────────────────────────────
router.get("/admin/stocktakes", requireTeam, guard("GET /admin/stocktakes"), async (req: Request, res: Response): Promise<void> => {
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
router.post("/admin/stocktakes", requireTeam, guard("POST /admin/stocktakes"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  if (postingDateProbe.safeParse(req.body).data === true) {
    res.status(400).json({ error: "posting_date_not_allowed", code: "ST081" });
    return;
  }
  const parsed = createStocktakeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Title is required" });
    return;
  }

  const { title, notes, is_opening_count, is_full } = parsed.data;
  // #538 §4.3: the opening count needs stock.adjust.
  if (is_opening_count && !can(req, "stock.adjust")) {
    res.status(403).json({ error: "missing_permission" });
    return;
  }

  const payload = {
    title,
    notes: notes ? notes.trim() || null : null,
    status: "draft" as const,
    is_opening_count: Boolean(is_opening_count),
    is_full: Boolean(is_full),
    created_by: user.id,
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
    details: { title, is_opening_count: Boolean(is_opening_count), is_full: Boolean(is_full) },
  });
  res.status(201).json(st);
});

// ─── 3. Get Stocktake Details & Lines (Blind to Snapshots) ────────────────────
router.get("/admin/stocktakes/:id", requireTeam, guard("GET /admin/stocktakes/:id"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const id = paramId(req.params.id);
  // #538 §4.3: without stock.adjust a counter sees only their own lines.
  const mineOnly = !can(req, "stock.adjust") || req.query.mine === "1" || req.query.mine === "true";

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
