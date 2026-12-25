import { Router } from "express";
import { z } from "zod";
import { DeleteCategoryBody, ReorderCategoriesBody } from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { validate } from "../../middlewares/validate";
import { writeAudit } from "../../lib/audit";
import { auditLabel } from "../../lib/audit-label";
import { callAdminRpc, sendDbError } from "../../lib/db-error";
import { param } from "../../lib/param";
import {
  CategoryWriteSchema,
  categoryRpcError,
  fillOmittedCategoryFields,
  missingAzName,
  validateParentCategory,
  type CategoryWrite,
} from "./categories-shared";

export { CategoryWriteSchema } from "./categories-shared";

const router = Router();
const AZ_NAME_REQUIRED = "The Azerbaijani name is required";
// DELETE usually comes without a body: treat a missing body as {}.
const DeleteBody = z.preprocess((b) => b ?? {}, DeleteCategoryBody);

// S12: owners and sellers create, edit and reorder categories (roles-and-permissions.md §2); only the owner deletes.
router.post("/admin/categories", requireTeam, guard("POST /admin/categories"), validate(CategoryWriteSchema), async (req, res): Promise<void> => {
  const admin = req.admin!;
  const { slug, icon_url, parent_id, translations, is_active, position } = req.validatedBody as CategoryWrite;
  if (missingAzName(translations)) {
    res.status(400).json({ error: AZ_NAME_REQUIRED });
    return;
  }
  if (parent_id) {
    const parentErr = await validateParentCategory(admin, parent_id);
    if (parentErr) {
      res.status(400).json({ error: parentErr });
      return;
    }
  }
  const { data: catId, error } = await callAdminRpc(admin, "admin_save_category", {
    p_category_id: null,
    p_slug: slug,
    p_icon_url: icon_url ?? null,
    p_parent_id: parent_id ?? null,
    p_translations: translations ?? [],
    p_is_active: is_active ?? null,
    p_position: position ?? null,
  });
  if (error || typeof catId !== "string") {
    sendDbError(req, res, error ?? new Error("Failed to create category"));
    return;
  }
  writeAudit({
    admin, req, actorId: req.user!.id, action: "create_category", entityType: "category", entityId: catId,
    details: { slug, parent_id: parent_id ?? null, is_active: is_active ?? true },
  });
  res.status(201).json({ id: catId });
});

router.put("/admin/categories/reorder", requireTeam, guard("PUT /admin/categories/reorder"), validate(ReorderCategoriesBody), async (req, res): Promise<void> => {
  const admin = req.admin!;
  const { parent_id, ids } = req.validatedBody as z.infer<typeof ReorderCategoriesBody>;
  const { error } = await callAdminRpc(admin, "admin_reorder_categories", { p_parent_id: parent_id, p_ids: ids });
  if (error) {
    const mapped = categoryRpcError(error);
    if (mapped) {
      res.status(mapped.status).json({ error: mapped.error });
      return;
    }
    sendDbError(req, res, error);
    return;
  }
  writeAudit({
    admin, req, actorId: req.user!.id, action: "reorder_categories", entityType: "category", entityId: parent_id ?? "root",
    details: { parent_id, ids },
  });
  res.json({ success: true });
});

router.patch("/admin/categories/:id", requireTeam, guard("PATCH /admin/categories/:id"), validate(CategoryWriteSchema), async (req, res): Promise<void> => {
  const admin = req.admin!;
  const rawId = param(req, "id");
  const body = req.validatedBody as CategoryWrite;
  const { slug, is_active, position } = body;
  if (!z.string().uuid().safeParse(rawId).success) {
    res.status(404).json({ error: "Category not found" });
    return;
  }
  const anyOmitted = body.icon_url === undefined || body.parent_id === undefined || body.translations === undefined;
  const filled = anyOmitted
    ? await fillOmittedCategoryFields(admin, rawId, body)
    : { icon_url: body.icon_url ?? null, parent_id: body.parent_id ?? null, translations: body.translations ?? [] };
  if (!filled) {
    res.status(404).json({ error: "Category not found" });
    return;
  }
  const { icon_url, parent_id, translations } = filled;
  if (missingAzName(translations)) {
    res.status(400).json({ error: AZ_NAME_REQUIRED });
    return;
  }
  if (parent_id) {
    const parentErr = await validateParentCategory(admin, parent_id, rawId);
    if (parentErr) {
      res.status(400).json({ error: parentErr });
      return;
    }
  }
  const { error: saveErr } = await callAdminRpc(admin, "admin_save_category", {
    p_category_id: rawId,
    p_slug: slug,
    p_icon_url: icon_url ?? null,
    p_parent_id: parent_id ?? null,
    p_translations: translations ?? [],
    p_is_active: is_active ?? null,
    p_position: position ?? null,
  });
  if (saveErr) {
    const mapped = categoryRpcError(saveErr);
    if (mapped) {
      res.status(mapped.status).json({ error: mapped.error });
      return;
    }
    sendDbError(req, res, saveErr);
    return;
  }
  writeAudit({
    admin, req, actorId: req.user!.id, action: "update_category", entityType: "category", entityId: rawId,
    details: { slug, parent_id: parent_id ?? null, ...(is_active === undefined ? {} : { is_active }) },
  });
  res.json({ success: true });
});

// Rule 11: products move to move_to and subcategories become main categories, in one transaction.
router.delete("/admin/categories/:id", requireTeam, guard("DELETE /admin/categories/:id"), validate(DeleteBody), async (req, res): Promise<void> => {
  const admin = req.admin!;
  const rawId = param(req, "id");
  const { move_to } = req.validatedBody as z.infer<typeof DeleteCategoryBody>;
  // #652: keep the name; the row is gone once the delete succeeds.
  const label = await auditLabel(admin, "category", rawId);
  const { data, error } = await callAdminRpc(admin, "admin_delete_category", {
    p_category_id: rawId,
    p_target_category_id: move_to ?? null,
  });
  if (error) {
    const mapped = categoryRpcError(error);
    if (mapped) {
      res.status(mapped.status).json({ error: mapped.error });
      return;
    }
    sendDbError(req, res, error);
    return;
  }
  const counts = (data ?? {}) as { moved_products?: number; promoted_subcategories?: number };
  const moved_products = counts.moved_products ?? 0;
  const promoted_subcategories = counts.promoted_subcategories ?? 0;
  writeAudit({
    admin, req, actorId: req.user!.id, action: "delete_category", entityType: "category", entityId: rawId,
    details: { label, move_to: move_to ?? null, moved_products, promoted_subcategories },
  });
  res.json({ success: true, moved_products, promoted_subcategories });
});

export default router;
