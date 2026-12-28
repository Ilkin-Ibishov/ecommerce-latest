import type { Request, Response } from "express";
import { CreateVariantBody } from "@workspace/api-zod";
import { writeAudit } from "../lib/audit";
import { parsePaginationQuery } from "../lib/pagination";
import { router, requireTeam, guard } from "./inventory-shared";
import { can } from "../middlewares/requireTeam";
import { param } from "../lib/param";
import { sendDbError } from "../lib/db-error";
import { detectBarcodeSource } from "../lib/barcode-lookup";
import { sendBarcodeConflictIfDuplicate } from "./admin/products-shared";
import { setOpeningCost } from "../lib/inventory/variant-cost";
import { loadProductOptionTypes, mapVariantOptions, validateOptionValueIds } from "../lib/inventory/variant-options";
import { resolveMovementReferenceLabels, type MovementLabelClient, type MovementRef } from "../lib/inventory/movement-labels";
import { zodErrorText } from "../lib/zod-error";

interface StockMovementRow extends MovementRef {
  stock_movement_costs?: { unit_cost: number | string | null; total_cost?: number | string | null } | Array<{ unit_cost: number | string | null; total_cost?: number | string | null }> | null;
  unit_cost?: number | null;
  [key: string]: unknown;
}

function isMovementRow(value: unknown): value is StockMovementRow {
  return typeof value === "object" && value !== null;
}

// ─── 2. Variant Movement History (Deliverables §7 item 6 / F4 unit_cost secrecy) ──
router.get("/admin/variants/:id/movements", requireTeam, guard("GET /admin/variants/:id/movements"), async (req: Request, res: Response) => {
  const parsed = parsePaginationQuery({ limit: "25", ...req.query });
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const { limit, offset } = parsed.data;

  const admin = req.admin!;
  const seesCost = can(req, "money.view"); // #538 §9.2: cost columns need money.view
  const variantId = param(req, "id");

  const selectCols = seesCost ? `id, variant_id, quantity_delta, reason, reference_type, reference_id,
      note, posting_date, transaction_id, correlation_id, created_at,
      users(id, full_name, role),
      stock_movement_costs(unit_cost, total_cost)` : `id, variant_id, quantity_delta, reason, reference_type, reference_id,
      note, posting_date, transaction_id, correlation_id, created_at,
      users(id, full_name, role)`;

  const { data: movements, count, error } = await admin
    .from("stock_movements")
    .select(selectCols, { count: "exact" })
    .eq("variant_id", variantId)
    .order("posting_date", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) return sendDbError(req, res, error);

  const rows: StockMovementRow[] = Array.isArray(movements) ? (movements as ReadonlyArray<unknown>).filter(isMovementRow) : [];
  const labelClient: MovementLabelClient = {
    from: (table) => ({
      select: (cols) => ({
        in: (col, ids) => admin.from(table).select(cols).in(col, ids),
      }),
    }),
  };
  const refLabels = await resolveMovementReferenceLabels(labelClient, rows);
  const sanitized = rows.map((m) => {
    const reference_label = m.reference_type && m.reference_id
      ? refLabels.get(`${m.reference_type}:${m.reference_id}`) ?? null
      : null;
    if (!seesCost) {
      const { stock_movement_costs: _costs, unit_cost: _unitCost, ...safeRow } = m;
      return { ...safeRow, reference_label };
    }
    const smc = Array.isArray(m.stock_movement_costs) ? m.stock_movement_costs[0] : m.stock_movement_costs;
    const unitCost = smc?.unit_cost != null ? Number(smc.unit_cost) : null;
    const { stock_movement_costs: _costs, ...rest } = m;
    return { ...rest, unit_cost: unitCost, reference_label };
  });

  return res.json({ movements: sanitized, total: count ?? sanitized.length });
});

// ─── 3. Variant Management for Product ────────────────────────
router.get("/admin/products/:id/variants", requireTeam, guard("GET /admin/products/:id/variants"), async (req: Request, res: Response) => {
  const admin = req.admin!;
  const seesCost = can(req, "money.view"); // #538 §9.2: cost columns need money.view
  const productId = param(req, "id");

  const selectCols = seesCost
    ? `id, product_id, sku, price, on_hand, unit_of_measure, track_stock, low_stock_threshold, is_default, sort_order, archived_at,
       variant_barcodes (id, barcode, source, is_primary, pack_quantity, pack_unit),
       variant_option_values(option_value_id, product_option_values(id, value, option_type_id)),
       variant_costs (cost_price, cost_is_free)`
    : `id, product_id, sku, price, on_hand, unit_of_measure, track_stock, low_stock_threshold, is_default, sort_order, archived_at,
       variant_barcodes (id, barcode, source, is_primary, pack_quantity, pack_unit),
       variant_option_values(option_value_id, product_option_values(id, value, option_type_id))`;

  type VariantQueryRow = {
    variant_barcodes?: Array<{ barcode: string; is_primary?: boolean }> | null;
    variant_option_values?: unknown;
    variant_costs?: { cost_price: number | null; cost_is_free?: boolean | null } | Array<{ cost_price: number | null; cost_is_free?: boolean | null }> | null;
    [key: string]: unknown;
  };
  let query = admin
    .from("product_variants")
    .select(selectCols)
    .eq("product_id", productId);
  if (req.query.include_archived === "false") {
    query = query.is("archived_at", null);
  }
  const { data: variants, error } = await query.order("sort_order", { ascending: true });

  if (error) { sendDbError(req, res, error); return; }

  const { optionTypes, error: optErr } = await loadProductOptionTypes(admin, productId);
  if (optErr) { sendDbError(req, res, optErr); return; }
  const optionTypesById = new Map(optionTypes.map((ot) => [ot.id, { name: ot.name, sort_order: ot.sort_order }]));

  const rows = (Array.isArray(variants) ? variants : []) as unknown as VariantQueryRow[];
  const mapped = rows.map((v) => {
    const barcodes = Array.isArray(v.variant_barcodes) ? v.variant_barcodes : [];
    const primary = barcodes.find((b) => b.is_primary) ?? barcodes[0];
    const vc = Array.isArray(v.variant_costs) ? v.variant_costs[0] : v.variant_costs;
    const costPrice = seesCost ? (vc?.cost_price != null ? Number(vc.cost_price) : null) : undefined;
    const costIsFree = seesCost ? Boolean(vc?.cost_is_free) : undefined;

    return {
      ...v,
      options: mapVariantOptions(v.variant_option_values, optionTypesById),
      barcode: primary?.barcode ?? null,
      barcodes,
      ...(seesCost ? { cost_price: costPrice, cost_is_free: costIsFree } : {}),
    };
  });

  res.json({ variants: mapped, option_types: optionTypes });
  return;
});

// Create a variant. The body carries the list price and the opening cost, so it needs products.manage and money.view
// (#538 §4.3: price → products.manage, cost → products.manage + money.view; CAT-008 kept sellers out).
router.post("/admin/products/:id/variants", requireTeam, guard("POST /admin/products/:id/variants"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const productId = param(req, "id");

  if (!(can(req, "products.manage") && can(req, "money.view"))) {
    res.status(403).json({ error: "missing_permission" });
    return;
  }

  // Validated after the permission check so a refused caller gets 403, whatever they send.
  const parsed = CreateVariantBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: zodErrorText(parsed.error) });
    return;
  }
  const body = parsed.data;
  const { sku, barcode, price, initial_quantity, unit_of_measure, sort_order, option_value_ids, cost_price, cost_is_free, track_stock, low_stock_threshold, pack_quantity, pack_unit } = body;

  // The opening cost is required (rules §2); 0 needs the free tick, checked by set_opening_cost.
  if (typeof cost_price !== "number") {
    res.status(400).json({ error: "cost_required" });
    return;
  }

  const openingQty = Number(initial_quantity ?? 0);
  if (!Number.isFinite(openingQty) || openingQty < 0) {
    res.status(400).json({ error: "initial_quantity must be a non-negative number" });
    return;
  }

  let validatedOptionValueIds: string[] = [];
  if (Array.isArray(option_value_ids) && option_value_ids.length > 0) {
    const { data: prod, error: prodErr } = await admin.from("products").select("id").eq("id", productId).maybeSingle();
    if (prodErr) { sendDbError(req, res, prodErr); return; }
    if (!prod) { res.status(404).json({ error: "Product not found", code: "product_not_found" }); return; }
    const checked = await validateOptionValueIds(admin, productId, option_value_ids);
    if (!checked.ok) {
      if (checked.status === 500) {
        sendDbError(req, res, checked.cause ?? new Error(checked.message));
        return;
      }
      res.status(checked.status).json({ error: checked.message, code: checked.code });
      return;
    }
    validatedOptionValueIds = checked.valueIds;
  }

  const { data: variant, error } = await admin
    .from("product_variants")
    .insert({
      product_id: productId,
      sku: sku ? String(sku).trim() : null,
      price,
      on_hand: 0,
      unit_of_measure: unit_of_measure || "pcs",
      track_stock: track_stock !== undefined ? !!track_stock : true,
      low_stock_threshold: typeof low_stock_threshold === "number" && low_stock_threshold >= 0 ? low_stock_threshold : null,
      is_default: false,
      sort_order: sort_order ?? 0,
    })
    .select("id")
    .single();

  if (error || !variant) {
    sendDbError(req, res, error);
    return;
  }

  const cleanupVariant = async (): Promise<void> => {
    await admin.from("product_variants").delete().eq("id", variant.id);
  };

  // Attach barcode to variant_barcodes table (F3 / A3)
  if (barcode && String(barcode).trim()) {
    const cleanBarcode = String(barcode).trim();
    const { error: bcErr } = await admin.from("variant_barcodes").insert({
      variant_id: variant.id,
      barcode: cleanBarcode,
      source: detectBarcodeSource(cleanBarcode),
      is_primary: true,
      pack_quantity: typeof pack_quantity === "number" && pack_quantity > 0 ? pack_quantity : 1,
      pack_unit: pack_unit ? String(pack_unit).trim() : (unit_of_measure || "pcs"),
    });
    if (bcErr) {
      await cleanupVariant();
      if (sendBarcodeConflictIfDuplicate(res, bcErr)) return;
      sendDbError(req, res, bcErr);
      return;
    }
  }

  // Attach option values
  if (validatedOptionValueIds.length > 0) {
    const { error: optErr } = await admin.from("variant_option_values").insert(
      validatedOptionValueIds.map((valId: string) => ({ variant_id: variant.id, option_value_id: valId }))
    );
    if (optErr) {
      await cleanupVariant();
      sendDbError(req, res, optErr);
      return;
    }
  }

  // Opening cost, before the opening movement so that movement is valued at it.
  const { error: costErr } = await setOpeningCost(admin, variant.id, cost_price, cost_is_free === true);
  if (costErr) {
    await cleanupVariant();
    sendDbError(req, res, costErr);
    return;
  }

  // Initial stock movement (inserted last so earlier failures can cleanly delete orphan variant)
  if (openingQty > 0) {
    const { error: moveErr } = await admin.from("stock_movements").insert({
      variant_id: variant.id,
      quantity_delta: openingQty,
      reason: "opening_balance",
      reference_type: "manual",
      actor_id: user.id,
      note: "Initial variant opening balance",
    });
    if (moveErr) {
      await cleanupVariant();
      sendDbError(req, res, moveErr);
      return;
    }
  }

  writeAudit({ admin, req, actorId: user.id, action: "create_variant", entityType: "product_variant", entityId: variant.id, details: body });
  res.status(201).json({ id: variant.id });
});
