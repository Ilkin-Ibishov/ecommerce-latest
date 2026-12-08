import { productsRouter as router } from "./products-router";
import { z } from "zod";
import rateLimit from "express-rate-limit";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { validate } from "../../middlewares/validate";
import { checkQuota } from "../../middlewares/enforceQuota";
import { storeIdOf } from "../../lib/store-scope";
import { writeAudit } from "../../lib/audit";
import { mapDbError } from "../../lib/db-error";
import { MAX_IMPORT_ROWS } from "../../services/product-import";
import { applyImport, planImport } from "../../services/product-import-run";

// Product import (#257). The browser parses CSV and sends plain rows; see docs/design-notes/product-import.md.
const ImportBodySchema = z.object({
  dry_run: z.boolean(),
  rows: z.array(z.record(z.string(), z.unknown())).min(1).max(MAX_IMPORT_ROWS),
});

const importLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false });

router.post("/admin/products/import", requireAdmin, importLimiter, validate(ImportBodySchema), async (req, res): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const { dry_run, rows } = req.validatedBody as z.infer<typeof ImportBodySchema>;

  const { plan, error } = await planImport(admin, rows);
  if (!plan) {
    const mapped = mapDbError(error);
    res.status(mapped.status).json(mapped.body);
    return;
  }

  if (!dry_run) {
    if (plan.createCount > 0) {
      const quota = await checkQuota(storeIdOf(req), "products", plan.createCount);
      if (!quota.allowed) {
        res.status(quota.httpStatus).json({ error: quota.error });
        return;
      }
    }
    await applyImport(admin, plan, user.id, (obj, msg) => req.log.warn(obj, msg));
  }

  const summary = { create: 0, update: 0, unchanged: 0, error: 0 };
  for (const r of plan.results) summary[r.action] += 1;
  if (!dry_run) {
    writeAudit({ admin, req, actorId: user.id, action: "import_products", entityType: "product", entityId: null, details: { ...summary } });
  }
  res.json({ dry_run, summary, rows: plan.results });
});
