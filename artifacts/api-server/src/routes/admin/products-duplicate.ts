import { productsRouter as router } from "./products-router";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { enforceQuota } from "../../middlewares/enforceQuota";
import { writeAudit } from "../../lib/audit";
import { callAdminRpc, isStErrorCode, sendDbError } from "../../lib/db-error";
import { sendProductDbError } from "./products-shared";
import { param } from "../../lib/param";

// Task 10 — Duplicate product
router.post("/admin/products/:id/duplicate", requireTeam, guard("POST /admin/products/:id/duplicate"), enforceQuota("products"), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const rawId = param(req, "id");
  const admin = ctx.admin;
  const { data: newProductId, error } = await callAdminRpc(admin, "admin_duplicate_product", {
    p_product_id: rawId,
  });
  if (error) {
    if (isStErrorCode(error, "ST016")) {
      res.status(404).json({ error: "Product not found" });
      return;
    }
    sendProductDbError(req, res, error);
    return;
  }
  if (typeof newProductId !== "string") {
    sendProductDbError(req, res, new Error("Failed to duplicate product"));
    return;
  }

  writeAudit({ admin, req, actorId: ctx.user.id, action: "duplicate_product", entityType: "product", entityId: newProductId, details: { source_id: rawId } });
  res.status(201).json({ id: newProductId });
});

