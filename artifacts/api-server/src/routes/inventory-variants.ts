import type { Request, Response } from "express";
import { writeAudit } from "../lib/audit";
import { parsePaginationQuery } from "../lib/pagination";
import { router, requireStaffOrAdmin } from "./inventory-shared";

// ─── 2. Variant Movement History (Deliverables §7 item 6 / F4 unit_cost secrecy) ──
router.get("/admin/variants/:id/movements", requireStaffOrAdmin, async (req: Request, res: Response) => {
  const parsed = parsePaginationQuery({ limit: "25", ...req.query });
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const { limit, offset } = parsed.data;

  const admin = (req as any).admin;
  const userRole = (req as any).userRole;
  const variantId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

  const selectCols = userRole === "admin" ? `id, variant_id, quantity_delta, reason, reference_type, reference_id,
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

  if (error) return res.status(500).json({ error: error.message });

  const isStaff = userRole === "staff";
  const sanitized = (movements ?? []).map((m: any) => {
    if (isStaff) {
      const { stock_movement_costs, unit_cost, ...safeRow } = m;
      return safeRow;
    }
    const smc = Array.isArray(m.stock_movement_costs) ? m.stock_movement_costs[0] : m.stock_movement_costs;
    const unitCost = smc?.unit_cost != null ? Number(smc.unit_cost) : null;
    const { stock_movement_costs, ...rest } = m;
    return { ...rest, unit_cost: unitCost };
  });

  return res.json({ movements: sanitized, total: count ?? sanitized.length });
});

// ─── 3. Variant Management for Product ────────────────────────
router.get("/admin/products/:id/variants", requireStaffOrAdmin, async (req: Request, res: Response) => {
  const admin = (req as any).admin;
  const userRole = (req as any).userRole;
  const productId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

  const selectCols = userRole === "admin"
    ? `
      id, product_id, sku, price, on_hand, unit_of_measure, track_stock, low_stock_threshold, is_default, sort_order,
      variant_barcodes (id, barcode, source, is_primary, pack_quantity, pack_unit),
      variant_option_values(option_value_id, product_option_values(id, value, option_type_id)),
      variant_costs (cost_price)
    `
    : `
      id, product_id, sku, price, on_hand, unit_of_measure, track_stock, low_stock_threshold, is_default, sort_order,
      variant_barcodes (id, barcode, source, is_primary, pack_quantity, pack_unit),
      variant_option_values(option_value_id, product_option_values(id, value, option_type_id))
    `;

  const { data: variants, error } = await (admin as any)
    .from("product_variants")
    .select(selectCols)
    .eq("product_id", productId)
    .order("sort_order", { ascending: true });

  if (error) return res.status(500).json({ error: error.message });

  const mapped = (variants ?? []).map((v: any) => {
    const primary = (v.variant_barcodes ?? []).find((b: any) => b.is_primary) ?? v.variant_barcodes?.[0];
    const costPrice = userRole === "admin"
      ? (Array.isArray(v.variant_costs) ? v.variant_costs[0]?.cost_price : v.variant_costs?.cost_price) ?? 0
      : undefined;

    return {
      ...v,
      barcode: primary?.barcode ?? null,
      barcodes: v.variant_barcodes ?? [],
      ...(userRole === "admin" ? { cost_price: costPrice } : {}),
    };
  });

  return res.json({ variants: mapped });
});

// Create a variant (CAT-008: admin-only; prevents staff setting prices or posting opening_balance stock)
router.post("/admin/products/:id/variants", requireStaffOrAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const userRole = req.userRole;
  const productId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { sku, barcode, price, initial_quantity, unit_of_measure, sort_order, option_value_ids, cost_price, track_stock, low_stock_threshold, pack_quantity, pack_unit } = req.body;

  if (userRole !== "admin") {
    res.status(403).json({ error: "Only administrators can create product variants" });
    return;
  }

  if (typeof price !== "number" || !Number.isFinite(price) || price < 0) {
    res.status(400).json({ error: "price must be a non-negative number" });
    return;
  }

  const openingQty = Number(initial_quantity ?? 0);
  if (!Number.isFinite(openingQty) || openingQty < 0) {
    res.status(400).json({ error: "initial_quantity must be a non-negative number" });
    return;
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
    const status = error?.code === "23505" || error?.code === "23503" ? 409 : 400;
    res.status(status).json({ error: error?.message ?? "Failed to create variant" });
    return;
  }

  const cleanupVariant = async (): Promise<void> => {
    await admin.from("product_variants").delete().eq("id", variant.id);
  };

  // Attach barcode to variant_barcodes table (F3 / A3)
  if (barcode && String(barcode).trim()) {
    const { error: bcErr } = await admin.from("variant_barcodes").insert({
      variant_id: variant.id,
      barcode: String(barcode).trim(),
      source: "manufacturer",
      is_primary: true,
      pack_quantity: typeof pack_quantity === "number" && pack_quantity > 0 ? pack_quantity : 1,
      pack_unit: pack_unit ? String(pack_unit).trim() : (unit_of_measure || "pcs"),
    });
    if (bcErr) {
      await cleanupVariant();
      const status = bcErr.code === "23505" ? 409 : 400;
      res.status(status).json({ error: bcErr.message });
      return;
    }
  }

  // Attach option values
  if (Array.isArray(option_value_ids) && option_value_ids.length > 0) {
    const { error: optErr } = await admin.from("variant_option_values").insert(
      option_value_ids.map((valId: string) => ({ variant_id: variant.id, option_value_id: valId }))
    );
    if (optErr) {
      await cleanupVariant();
      res.status(400).json({ error: optErr.message });
      return;
    }
  }

  // Cost price (admin only)
  const { error: costErr } = await admin.from("variant_costs").insert({
    variant_id: variant.id,
    cost_price: typeof cost_price === "number" && cost_price >= 0 ? cost_price : 0,
  });
  if (costErr) {
    await cleanupVariant();
    res.status(500).json({ error: costErr.message });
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
      res.status(400).json({ error: moveErr.message });
      return;
    }
  }

  writeAudit({ admin, req, actorId: user.id, action: "create_variant", entityType: "product_variant", entityId: variant.id, details: req.body });
  res.status(201).json({ id: variant.id });
});
