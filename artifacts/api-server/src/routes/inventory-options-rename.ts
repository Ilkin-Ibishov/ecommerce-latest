import type { Request, Response } from "express";
import { RenameProductOptionTypeBody, RenameProductOptionValueBody } from "@workspace/api-zod";
import { router, requireTeam, guard } from "./inventory-shared";
import { writeAudit } from "../lib/audit";
import { param } from "../lib/param";
import { sendDbError } from "../lib/db-error";
import { zodErrorText } from "../lib/zod-error";
import { foldOptionLabel } from "../lib/inventory/variant-options";

const isUnique = (err: unknown) => typeof err === "object" && err !== null && (err as { code?: string }).code === "23505";
const TYPE_EXISTS = { error: "This option already exists for this product.", code: "option_type_exists" };
const VALUE_EXISTS = { error: "This option value already exists.", code: "option_value_exists" };

// #785 US-1: rename an option type. Past orders keep their own snapshot, so one UPDATE is the whole write.
router.patch("/admin/options/:optionTypeId", requireTeam, guard("PATCH /admin/options/:optionTypeId"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const optionTypeId = param(req, "optionTypeId");
  const parsed = RenameProductOptionTypeBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: zodErrorText(parsed.error), code: "invalid_input" }); return; }
  const name = parsed.data.name.trim();
  if (!name) { res.status(400).json({ error: "Option name is required.", code: "option_name_required" }); return; }

  const { data: optType, error: findErr } = await admin.from("product_option_types").select("id, name, product_id").eq("id", optionTypeId).maybeSingle();
  if (findErr) { sendDbError(req, res, findErr); return; }
  if (!optType) { res.status(404).json({ error: "Option type not found", code: "option_type_not_found" }); return; }

  const { data: types, error: listErr } = await admin.from("product_option_types").select("id, name").eq("product_id", optType.product_id);
  if (listErr) { sendDbError(req, res, listErr); return; }
  if ((types ?? []).some((t) => t.id !== optionTypeId && foldOptionLabel(t.name) === foldOptionLabel(name))) {
    res.status(409).json(TYPE_EXISTS);
    return;
  }

  const { error: updErr } = await admin.from("product_option_types").update({ name }).eq("id", optionTypeId);
  if (updErr) {
    if (isUnique(updErr)) { res.status(409).json(TYPE_EXISTS); return; }
    sendDbError(req, res, updErr);
    return;
  }
  writeAudit({ admin, req, actorId: user.id, action: "rename_product_option", entityType: "product_option_type", entityId: optionTypeId, details: { product_id: optType.product_id, old: optType.name, new: name } });
  res.json({ success: true });
});

router.patch("/admin/option-values/:valueId", requireTeam, guard("PATCH /admin/option-values/:valueId"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const valueId = param(req, "valueId");
  const parsed = RenameProductOptionValueBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: zodErrorText(parsed.error), code: "invalid_input" }); return; }
  const value = parsed.data.value.trim();
  if (!value) { res.status(400).json({ error: "Option value is required.", code: "option_value_required" }); return; }

  const { data: optVal, error: findErr } = await admin.from("product_option_values").select("id, value, option_type_id").eq("id", valueId).maybeSingle();
  if (findErr) { sendDbError(req, res, findErr); return; }
  if (!optVal) { res.status(404).json({ error: "Option value not found", code: "option_value_not_found" }); return; }

  const { data: values, error: listErr } = await admin.from("product_option_values").select("id, value").eq("option_type_id", optVal.option_type_id);
  if (listErr) { sendDbError(req, res, listErr); return; }
  if ((values ?? []).some((v) => v.id !== valueId && foldOptionLabel(v.value) === foldOptionLabel(value))) {
    res.status(409).json(VALUE_EXISTS);
    return;
  }

  const { error: updErr } = await admin.from("product_option_values").update({ value }).eq("id", valueId);
  if (updErr) {
    if (isUnique(updErr)) { res.status(409).json(VALUE_EXISTS); return; }
    sendDbError(req, res, updErr);
    return;
  }
  writeAudit({ admin, req, actorId: user.id, action: "rename_product_option_value", entityType: "product_option_value", entityId: valueId, details: { option_type_id: optVal.option_type_id, old: optVal.value, new: value } });
  res.json({ success: true });
});
