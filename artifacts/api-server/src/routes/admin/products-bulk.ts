import { productsRouter as router } from "./products-router";
import { z } from "zod";
import { BulkDeleteProductsBody, BulkSetProductFlagBody } from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { isProductHistoryRefusal, PRODUCT_HAS_HISTORY } from "./products-shared";
import { validate } from "../../middlewares/validate";
import { writeAudit } from "../../lib/audit";
import { callAdminRpc, mapDbError, sendDbError } from "../../lib/db-error";

// Bulk product operations — MUST be registered BEFORE the /:id routes so the
// literal "bulk-flag" / "bulk" paths are matched ahead of the `:id` param route
// (otherwise `/:id` shadows them, treating "bulk-flag"/"bulk" as a product id).
const BulkFlagProductsSchema = BulkSetProductFlagBody.extend({
  ids: z.array(z.string().min(1)).min(1).max(200),
});

// Bulk flag update
router.patch("/admin/products/bulk-flag", requireTeam, guard("PATCH /admin/products/bulk-flag"), validate(BulkFlagProductsSchema), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const { ids, field, value } = req.validatedBody as z.infer<typeof BulkFlagProductsSchema>;
  const flagPatch: { is_featured?: boolean; is_on_sale?: boolean; is_deal_of_day?: boolean } =
    field === "is_featured"
      ? { is_featured: value }
      : field === "is_on_sale"
        ? { is_on_sale: value }
        : { is_deal_of_day: value };
  const { data: updated, error } = await ctx.admin
    .from("products")
    .update(flagPatch)
    .in("id", ids)
    .select("id");

  if (error) {
    sendDbError(req, res, error);
    return;
  }

  const updatedIds = (updated ?? []).map((row) => row.id);
  if (updatedIds.length === 0) {
    res.status(404).json({ error: "No matching products found", count: 0, updatedIds: [] });
    return;
  }
  writeAudit({
    admin: ctx.admin,
    req,
    actorId: ctx.user.id,
    action: "bulk_flag_products",
    entityType: "product",
    entityId: null,
    details: { ids: updatedIds, field, value },
  });
  res.json({ success: true, count: updatedIds.length, updatedIds });
});

const BulkDeleteProductsSchema = BulkDeleteProductsBody.extend({
  ids: z.array(z.string().min(1)).min(1).max(200),
});

// Bulk delete (CAT-005: check errors per id, report deleted & failed, audit only deleted)
router.delete("/admin/products/bulk", requireTeam, guard("DELETE /admin/products/bulk"), validate(BulkDeleteProductsSchema), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const { ids } = req.validatedBody as z.infer<typeof BulkDeleteProductsSchema>;
  const uniqueIds = [...new Set(ids)];

  const deleted: string[] = [];
  const failed: Array<{ id: string; error: string; code?: string }> = [];

  for (const id of uniqueIds) {
    const { data, error } = await ctx.admin
      .from("products")
      .delete()
      .eq("id", id)
      .select("id");

    if (error) {
      const history = isProductHistoryRefusal(error);
      failed.push({ id, error: history ? PRODUCT_HAS_HISTORY : mapDbError(error).body.error, code: history ? PRODUCT_HAS_HISTORY : error.code });
    } else if (!data || data.length === 0) {
      failed.push({ id, error: "Product not found", code: "NOT_FOUND" });
    } else {
      deleted.push(id);
    }
  }

  if (deleted.length > 0) {
    writeAudit({
      admin: ctx.admin,
      req,
      actorId: ctx.user.id,
      action: "bulk_delete_products",
      entityType: "product",
      entityId: null,
      details: { ids: deleted, failed_count: failed.length },
    });
  }

  if (failed.length === 0) {
    res.json({ success: true, count: deleted.length, deleted, failed: [] });
    return;
  }

  if (deleted.length === 0) {
    const hasFkConflict = failed.some((f) => f.code === PRODUCT_HAS_HISTORY);
    const allNotFound = failed.every((f) => f.code === "NOT_FOUND");
    const status = hasFkConflict ? 409 : allNotFound ? 404 : 400;
    res.status(status).json({
      error: failed[0].error,
      count: 0,
      deleted: [],
      failed,
    });
    return;
  }

  res.status(207).json({
    success: false,
    error: `${failed.length} product(s) could not be deleted: ${failed[0].error}`,
    count: deleted.length,
    deleted,
    failed,
  });
});

