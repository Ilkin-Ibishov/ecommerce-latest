import type { Request, Response } from "express";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";
import { sendStockItemsError } from "../../lib/stock-item-errors";
import { refuseOpeningCosts } from "../../lib/stocktake-opening-costs";
import {
  router,
  PostStocktakeRpcClient,
  openingCostsSchema,
  paramId,
  pickProductTitle,
  postStocktakeSchema,
  variantTitles,
  type RawVariantTitleRow,
  type VariantTitleDb,
} from "./stocktakes-shared";

// ─── 8. Set Opening Costs (Owner-Only) ────────────────────────────────────────
router.post("/admin/stocktakes/:id/opening-costs", requireTeam, guard("POST /admin/stocktakes/:id/opening-costs"), async (req: Request, res: Response): Promise<void> => {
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

  // Audit findings 1 and 4: no opening cost for an item that has a cost; 0 only with the free tick.
  const ids = parsed.data.costs.map((c) => c.variant_id);
  const [costRes, itemRes] = await Promise.all([
    admin.from("variant_costs").select("variant_id, cost_is_free, opening_cost, avg_cost, cost_price").in("variant_id", ids),
    admin.from("product_variants").select("id, sku, products(product_translations(lang_code, title))").in("id", ids),
  ]);
  if (costRes.error || itemRes.error) {
    sendDbError(req, res, costRes.error ?? itemRes.error);
    return;
  }
  const variants = (itemRes.data ?? []) as unknown as RawVariantTitleRow[];
  const refusal = refuseOpeningCosts(parsed.data.costs, {
    costs: costRes.data ?? [],
    items: new Map(variants.map((v) => [v.id, { sku: v.sku, title: pickProductTitle(v) }])),
  });
  if (refusal) {
    res.status(refusal.status).json(refusal.body);
    return;
  }

  const rows = parsed.data.costs.map((c) => ({
    stocktake_id: id,
    variant_id: c.variant_id,
    opening_unit_cost: c.opening_unit_cost,
    cost_is_free: c.opening_unit_cost === 0 && c.cost_is_free === true,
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
router.post("/admin/stocktakes/:id/post", requireTeam, guard("POST /admin/stocktakes/:id/post"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const id = paramId(req.params.id);
  const parsed = postStocktakeSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "confirmed_uncounted must be a list of {variant_id, on_hand}" });
    return;
  }
  const confirmed = parsed.data.confirmed_uncounted ?? null;

  // S4: a full count posts only when the owner confirmed exactly its "set to 0" list, items and quantities (ST082
  // names the list as it is now).
  const rpcClient = admin as unknown as PostStocktakeRpcClient;
  const { error } = await rpcClient.rpc("post_stocktake", {
    p_stocktake_id: id,
    p_actor_id: user.id,
    p_confirmed_uncounted: confirmed,
  });
  if (error) {
    sendStockItemsError(req, res, error);
    return;
  }

  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "post_stocktake",
    entityType: "stocktake",
    entityId: id,
    details: { confirmed_uncounted: confirmed ?? [] },
  });
  res.json({ success: true });
});

// ─── 10. Items a full count would set to 0 (Owner-Only, S4) ─────────────────
router.get("/admin/stocktakes/:id/uncounted", requireTeam, guard("GET /admin/stocktakes/:id/uncounted"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const id = paramId(req.params.id);
  const rpcClient = admin as unknown as PostStocktakeRpcClient;
  const { data, error } = await rpcClient.rpc("stocktake_uncounted", { p_stocktake_id: id });
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  const rows = data ?? [];
  const { titles, error: tErr } = await variantTitles(admin as unknown as VariantTitleDb, rows.map((r) => r.variant_id));
  if (tErr) {
    sendDbError(req, res, tErr);
    return;
  }
  res.json({
    items: rows.map((r) => ({
      variant_id: r.variant_id,
      sku: r.sku ?? null,
      title: titles.get(r.variant_id) ?? null,
      on_hand: Number(r.on_hand),
    })),
  });
});
