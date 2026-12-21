import type { Request, Response } from "express";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { computeStocktakeVariance } from "../../lib/stocktake-variance";
import { sendDbError } from "../../lib/db-error";
import { router, resolveConflictSchema, paramId } from "./stocktakes-shared";

// ─── 6. Variance Review & Shrinkage Report (Owner-Only) ──────────────────────
router.get("/admin/stocktakes/:id/variance", requireTeam, guard("GET /admin/stocktakes/:id/variance"), async (req: Request, res: Response): Promise<void> => {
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
router.post("/admin/stocktakes/:id/resolve", requireTeam, guard("POST /admin/stocktakes/:id/resolve"), async (req: Request, res: Response): Promise<void> => {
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
