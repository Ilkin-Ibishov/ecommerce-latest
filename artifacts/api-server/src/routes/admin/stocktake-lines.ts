import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { AddStocktakeLineBody, UpdateStocktakeLineBody } from "@workspace/api-zod";
import { requireTeam, guard, can } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";

const router = Router();

interface RawVariantLookupRow {
  sku: string | null;
  track_stock: boolean;
  products?: {
    product_translations?: Array<{ lang_code: string; title: string }> | null;
  } | null;
}

// Orval emits zod.number() for integer fields, so enforce whole units explicitly for v1 (#408).
export const addStocktakeLineSchema = AddStocktakeLineBody.extend({
  variant_id: z.string().uuid(),
  counted_quantity: z.number().int().finite().min(0),
});

export const updateStocktakeLineSchema = UpdateStocktakeLineBody.extend({
  counted_quantity: z.number().int().finite().min(0),
});

function paramId(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? (raw[0] ?? "") : (raw ?? "");
}

function pickProductTitle(variant: RawVariantLookupRow): string | null {
  const translations = variant.products?.product_translations ?? [];
  return translations.find((t) => t.lang_code === "az")?.title ?? translations[0]?.title ?? null;
}

// ─── 1. Scan / Add Line to Draft Stocktake ────────────────────────────────────
router.post("/admin/stocktakes/:id/lines", requireTeam, guard("POST /admin/stocktakes/:id/lines"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const stocktakeId = paramId(req.params.id);
  const parsed = addStocktakeLineSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Valid variant_id and non-negative counted_quantity are required" });
    return;
  }

  const { variant_id, counted_quantity, location_note } = parsed.data;

  const { data: st, error: stErr } = await admin
    .from("stocktakes")
    .select("status")
    .eq("id", stocktakeId)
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
    res.status(400).json({ error: "Stocktake is not in draft status" });
    return;
  }

  const { data: rawVariant, error: varErr } = await admin
    .from("product_variants")
    .select("sku, track_stock, products(product_translations(lang_code, title))")
    .eq("id", variant_id)
    .maybeSingle();

  if (varErr) {
    sendDbError(req, res, varErr);
    return;
  }
  const variant = rawVariant as unknown as RawVariantLookupRow | null;
  if (!variant) {
    res.status(400).json({ error: "Variant not found" });
    return;
  }
  if (variant.track_stock === false) {
    res.status(400).json({ error: "Cannot count non-tracked variant on a stocktake" });
    return;
  }

  const { data: counterProfile } = await admin
    .from("users")
    .select("full_name")
    .eq("id", user.id)
    .maybeSingle();

  const { data: line, error } = await admin
    .from("stocktake_lines")
    .insert({
      stocktake_id: stocktakeId,
      variant_id,
      counter_id: user.id,
      counted_quantity,
      location_note: location_note ? location_note.trim() || null : null,
    })
    .select("id, stocktake_id, variant_id, counter_id, counted_quantity, location_note, created_at, updated_at")
    .single();

  if (error) {
    sendDbError(req, res, error);
    return;
  }

  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "add_stocktake_line",
    entityType: "stocktake_line",
    entityId: line.id,
    details: { stocktake_id: stocktakeId, variant_id, counted_quantity },
  });

  // Return blind-count response: NO snapshot_on_hand or expected_quantity
  res.status(201).json({
    ...line,
    sku: variant.sku ?? null,
    product_title: pickProductTitle(variant),
    counter_name: counterProfile?.full_name ?? null,
  });
});

// ─── 2. Update Line (Typo Fix Workflow - R1) ─────────────────────────────────
router.patch("/admin/stocktakes/:id/lines/:lineId", requireTeam, guard("PATCH /admin/stocktakes/:id/lines/:lineId"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const editsAll = can(req, "stock.adjust"); // #538 §4.3: stock.manage edits its own count lines only
  const stocktakeId = paramId(req.params.id);
  const lineId = paramId(req.params.lineId);
  const parsed = updateStocktakeLineSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Non-negative counted_quantity is required" });
    return;
  }

  const { counted_quantity, location_note } = parsed.data;

  const { data: st, error: stErr } = await admin
    .from("stocktakes")
    .select("status")
    .eq("id", stocktakeId)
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
    res.status(400).json({ error: `Cannot modify lines on a ${st.status} stocktake` });
    return;
  }

  const { data: existingLine, error: lineErr } = await admin
    .from("stocktake_lines")
    .select("id, counter_id")
    .eq("id", lineId)
    .eq("stocktake_id", stocktakeId)
    .maybeSingle();
  if (lineErr) {
    sendDbError(req, res, lineErr);
    return;
  }
  if (!existingLine) {
    res.status(404).json({ error: "Line not found" });
    return;
  }

  if (!editsAll && existingLine.counter_id !== user.id) {
    res.status(403).json({ error: "missing_permission" });
    return;
  }

  const updatePayload: {
    counted_quantity: number;
    updated_at: string;
    location_note?: string | null;
  } = {
    counted_quantity,
    updated_at: new Date().toISOString(),
  };
  if (location_note !== undefined) {
    updatePayload.location_note = location_note ? location_note.trim() || null : null;
  }

  const { data: updated, error } = await admin
    .from("stocktake_lines")
    .update(updatePayload)
    .eq("id", lineId)
    .eq("stocktake_id", stocktakeId)
    .select("id, stocktake_id, variant_id, counter_id, counted_quantity, location_note, created_at, updated_at")
    .maybeSingle();

  if (error) {
    sendDbError(req, res, error);
    return;
  }
  if (!updated) {
    res.status(404).json({ error: "Line not found" });
    return;
  }
  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "update_stocktake_line",
    entityType: "stocktake_line",
    entityId: lineId,
    details: { stocktake_id: stocktakeId, counted_quantity, location_note: updatePayload.location_note },
  });
  res.json(updated);
});

// ─── 3. Remove Line (Recount Workflow - R1) ──────────────────────────────────
router.delete("/admin/stocktakes/:id/lines/:lineId", requireTeam, guard("DELETE /admin/stocktakes/:id/lines/:lineId"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const editsAll = can(req, "stock.adjust"); // #538 §4.3: stock.manage edits its own count lines only
  const stocktakeId = paramId(req.params.id);
  const lineId = paramId(req.params.lineId);

  const { data: st, error: stErr } = await admin
    .from("stocktakes")
    .select("status")
    .eq("id", stocktakeId)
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
    res.status(400).json({ error: `Cannot delete lines on a ${st.status} stocktake` });
    return;
  }

  const { data: existingLine, error: lineErr } = await admin
    .from("stocktake_lines")
    .select("id, counter_id, variant_id")
    .eq("id", lineId)
    .eq("stocktake_id", stocktakeId)
    .maybeSingle();
  if (lineErr) {
    sendDbError(req, res, lineErr);
    return;
  }
  if (!existingLine) {
    res.status(404).json({ error: "Line not found" });
    return;
  }

  if (!editsAll && existingLine.counter_id !== user.id) {
    res.status(403).json({ error: "missing_permission" });
    return;
  }

  const { data: deleted, error } = await admin
    .from("stocktake_lines")
    .delete()
    .eq("id", lineId)
    .eq("stocktake_id", stocktakeId)
    .select("id");
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  if (!deleted || deleted.length === 0) {
    res.status(404).json({ error: "Line not found" });
    return;
  }

  const { data: remainingLines, error: remErr } = await admin
    .from("stocktake_lines")
    .select("id")
    .eq("stocktake_id", stocktakeId)
    .eq("variant_id", existingLine.variant_id);
  if (remErr) {
    sendDbError(req, res, remErr);
    return;
  }
  if (!remainingLines || remainingLines.length === 0) {
    const { error: cleanErr } = await admin
      .from("stocktake_opening_costs")
      .delete()
      .eq("stocktake_id", stocktakeId)
      .eq("variant_id", existingLine.variant_id);
    if (cleanErr) {
      sendDbError(req, res, cleanErr);
      return;
    }
  }
  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "delete_stocktake_line",
    entityType: "stocktake_line",
    entityId: lineId,
    details: { stocktake_id: stocktakeId, variant_id: existingLine.variant_id },
  });
  res.json({ success: true });
});

export default router;
