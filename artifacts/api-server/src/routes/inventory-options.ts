import type { Request, Response } from "express";
import { CreateProductOptionTypeBody, CreateProductOptionValueBody } from "@workspace/api-zod";
import { router, requireTeam, guard } from "./inventory-shared";
import { writeAudit } from "../lib/audit";
import { param } from "../lib/param";
import { sendDbError } from "../lib/db-error";
import { zodErrorText } from "../lib/zod-error";
import { foldOptionLabel, normalizeOptionLabels } from "../lib/inventory/variant-options";

const isUnique = (err: unknown) => typeof err === "object" && err !== null && (err as { code?: string }).code === "23505";

// POST /admin/products/:id/options — create an option type (and optional initial values) for a product
router.post("/admin/products/:id/options", requireTeam, guard("POST /admin/products/:id/options"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const productId = param(req, "id");
  const parsed = CreateProductOptionTypeBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: zodErrorText(parsed.error), code: "invalid_input" }); return; }
  const name = parsed.data.name.trim();
  if (!name) { res.status(400).json({ error: "Option name is required.", code: "option_name_required" }); return; }
  const rawValues = parsed.data.values ?? [];
  if (rawValues.some((v) => !v.trim())) {
    res.status(400).json({ error: "Option values cannot be blank.", code: "option_value_required" });
    return;
  }

  const { data: product, error: prodErr } = await admin.from("products").select("id").eq("id", productId).maybeSingle();
  if (prodErr) { sendDbError(req, res, prodErr); return; }
  if (!product) { res.status(404).json({ error: "Product not found", code: "product_not_found" }); return; }

  const { data: existingTypes, error: listErr } = await admin
    .from("product_option_types").select("id, name, sort_order").eq("product_id", productId)
    .order("sort_order", { ascending: false });
  if (listErr) { sendDbError(req, res, listErr); return; }
  if ((existingTypes ?? []).some((t) => foldOptionLabel(t.name) === foldOptionLabel(name))) {
    res.status(409).json({ error: "This option already exists for this product.", code: "option_type_exists" });
    return;
  }
  const nextOrder = existingTypes?.[0] ? (existingTypes[0].sort_order ?? 0) + 1 : 0;

  const { data: optionType, error: insertErr } = await admin
    .from("product_option_types").insert({ product_id: productId, name, sort_order: nextOrder })
    .select("id, name, sort_order").single();
  if (insertErr || !optionType) {
    if (isUnique(insertErr)) { res.status(409).json({ error: "This option already exists for this product.", code: "option_type_exists" }); return; }
    sendDbError(req, res, insertErr);
    return;
  }

  const labels = normalizeOptionLabels(rawValues);
  let values: Array<{ id: string; value: string; sort_order: number }> = [];
  if (labels.length > 0) {
    const { data: insertedValues, error: valErr } = await admin
      .from("product_option_values")
      .insert(labels.map((value, idx) => ({ option_type_id: optionType.id, value, sort_order: idx })))
      .select("id, value, sort_order");
    if (valErr) {
      const { error: cleanupErr } = await admin.from("product_option_types").delete().eq("id", optionType.id);
      if (cleanupErr) req.log.error({ err: cleanupErr, option_type_id: optionType.id }, "failed_to_cleanup_option_type");
      sendDbError(req, res, valErr);
      return;
    }
    values = (insertedValues ?? [])
      .map((v) => ({ id: v.id, value: v.value, sort_order: v.sort_order ?? 0 }))
      .sort((a, b) => a.sort_order - b.sort_order);
  }

  writeAudit({ admin, req, actorId: user.id, action: "create_product_option", entityType: "product_option_type", entityId: optionType.id, details: { product_id: productId, name, values: labels } });
  res.status(201).json({ id: optionType.id, name: optionType.name, sort_order: optionType.sort_order ?? 0, values });
});

// POST /admin/options/:optionTypeId/values — add a value to an existing option type
router.post("/admin/options/:optionTypeId/values", requireTeam, guard("POST /admin/options/:optionTypeId/values"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const optionTypeId = param(req, "optionTypeId");
  const parsed = CreateProductOptionValueBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: zodErrorText(parsed.error), code: "invalid_input" }); return; }
  const value = parsed.data.value.trim();
  if (!value) { res.status(400).json({ error: "Option value is required.", code: "option_value_required" }); return; }

  const { data: optType, error: typeErr } = await admin.from("product_option_types").select("id, product_id").eq("id", optionTypeId).maybeSingle();
  if (typeErr) { sendDbError(req, res, typeErr); return; }
  if (!optType) { res.status(404).json({ error: "Option type not found", code: "option_type_not_found" }); return; }

  const { data: existingVals, error: listErr } = await admin
    .from("product_option_values").select("value, sort_order").eq("option_type_id", optionTypeId)
    .order("sort_order", { ascending: false });
  if (listErr) { sendDbError(req, res, listErr); return; }
  if ((existingVals ?? []).some((v) => foldOptionLabel(v.value) === foldOptionLabel(value))) {
    res.status(409).json({ error: "This option value already exists.", code: "option_value_exists" });
    return;
  }
  const nextOrder = existingVals?.[0] ? (existingVals[0].sort_order ?? 0) + 1 : 0;

  const { data: inserted, error: insertErr } = await admin
    .from("product_option_values").insert({ option_type_id: optionTypeId, value, sort_order: nextOrder })
    .select("id, value, sort_order").single();
  if (insertErr || !inserted) {
    if (isUnique(insertErr)) { res.status(409).json({ error: "This option value already exists.", code: "option_value_exists" }); return; }
    sendDbError(req, res, insertErr);
    return;
  }

  writeAudit({ admin, req, actorId: user.id, action: "create_product_option_value", entityType: "product_option_value", entityId: inserted.id, details: { option_type_id: optionTypeId, value } });
  res.status(201).json({ id: inserted.id, value: inserted.value, sort_order: inserted.sort_order ?? 0 });
});

// DELETE /admin/options/:optionTypeId — delete an option type if no variant uses its values
router.delete("/admin/options/:optionTypeId", requireTeam, guard("DELETE /admin/options/:optionTypeId"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const optionTypeId = param(req, "optionTypeId");

  const { data: optType, error: findErr } = await admin
    .from("product_option_types").select("id, name, product_id, product_option_values(id)").eq("id", optionTypeId).maybeSingle();
  if (findErr) { sendDbError(req, res, findErr); return; }
  if (!optType) { res.status(404).json({ error: "Option type not found", code: "option_type_not_found" }); return; }

  const valueIds = (Array.isArray(optType.product_option_values) ? optType.product_option_values : []).map((v) => v.id);
  if (valueIds.length > 0) {
    const { data: used, error: useErr } = await admin.from("variant_option_values").select("variant_id").in("option_value_id", valueIds).limit(1);
    if (useErr) { sendDbError(req, res, useErr); return; }
    if (used && used.length > 0) { res.status(409).json({ error: "This option is assigned to one or more variants.", code: "option_in_use" }); return; }
  }

  const { error: delErr } = await admin.from("product_option_types").delete().eq("id", optionTypeId);
  if (delErr) { sendDbError(req, res, delErr); return; }
  writeAudit({ admin, req, actorId: user.id, action: "delete_product_option", entityType: "product_option_type", entityId: optionTypeId, details: { product_id: optType.product_id, name: optType.name } });
  res.json({ success: true });
});

// DELETE /admin/option-values/:valueId — delete an option value if no variant uses it
router.delete("/admin/option-values/:valueId", requireTeam, guard("DELETE /admin/option-values/:valueId"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const valueId = param(req, "valueId");

  const { data: optVal, error: findErr } = await admin.from("product_option_values").select("id, value, option_type_id").eq("id", valueId).maybeSingle();
  if (findErr) { sendDbError(req, res, findErr); return; }
  if (!optVal) { res.status(404).json({ error: "Option value not found", code: "option_value_not_found" }); return; }

  const { data: used, error: useErr } = await admin.from("variant_option_values").select("variant_id").eq("option_value_id", valueId).limit(1);
  if (useErr) { sendDbError(req, res, useErr); return; }
  if (used && used.length > 0) { res.status(409).json({ error: "This option value is assigned to one or more variants.", code: "option_value_in_use" }); return; }

  const { error: delErr } = await admin.from("product_option_values").delete().eq("id", valueId);
  if (delErr) { sendDbError(req, res, delErr); return; }
  writeAudit({ admin, req, actorId: user.id, action: "delete_product_option_value", entityType: "product_option_value", entityId: valueId, details: { option_type_id: optVal.option_type_id, value: optVal.value } });
  res.json({ success: true });
});
