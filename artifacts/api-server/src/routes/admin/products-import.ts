import { productsRouter as router } from "./products-router";
import { z } from "zod";
import rateLimit from "express-rate-limit";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { validate } from "../../middlewares/validate";
import { checkQuota } from "../../middlewares/enforceQuota";
import { storeIdOf } from "../../lib/store-scope";
import { writeAudit } from "../../lib/audit";
import { mapDbError } from "../../lib/db-error";
import { MAX_IMPORT_ROWS, decideAction, normalizeRow, type RowAction, type RowIssue } from "../../services/product-import";
import { createProduct, loadLookup, resolveCategories, updateProduct } from "../../services/product-import-db";
import { categoryKey } from "../../services/product-import";
import type { ImportRow } from "../../services/product-import";

// Product import (#257). The browser parses CSV/XLSX and sends plain rows; see docs/design-notes/product-import.md.
const ImportBodySchema = z.object({
  dry_run: z.boolean(),
  rows: z.array(z.record(z.string(), z.unknown())).min(1).max(MAX_IMPORT_ROWS),
});

const importLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false });

interface RowResult { row: number; sku: string | null; action: RowAction | "error"; errors: RowIssue[]; new_categories?: string[] }

router.post("/admin/products/import", requireAdmin, importLimiter, validate(ImportBodySchema), async (req, res): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const { dry_run, rows: rawRows } = req.validatedBody as z.infer<typeof ImportBodySchema>;

  const results: RowResult[] = rawRows.map((_, i) => ({ row: i + 1, sku: null, action: "error", errors: [] }));
  const parsed: Array<{ idx: number; row: ImportRow }> = [];
  const seen = new Set<string>();
  rawRows.forEach((raw, idx) => {
    const { row, errors } = normalizeRow(raw);
    results[idx].sku = row?.sku ?? (typeof raw.sku === "string" ? raw.sku : null);
    if (!row) { results[idx].errors = errors; return; }
    if (seen.has(row.sku)) { results[idx].errors = [{ code: "duplicate_sku", message: "sku appears more than once in the file" }]; return; }
    seen.add(row.sku);
    parsed.push({ idx, row });
  });

  const { lookup, error: lookupErr } = await loadLookup(admin, parsed.map((p) => p.row));
  if (!lookup) {
    res.status(mapDbError(lookupErr).status).json(mapDbError(lookupErr).body);
    return;
  }

  const plan: Array<{ idx: number; row: ImportRow; action: RowAction }> = [];
  for (const p of parsed) {
    if (lookup.variantOnlySkus.has(p.row.sku)) {
      results[p.idx].errors = [{ code: "variant_sku", message: "sku belongs to a product variant, not a simple product" }];
      continue;
    }
    const { action, errors } = decideAction(p.row, lookup.bySku.get(p.row.sku));
    if (errors.length) { results[p.idx].errors = errors; continue; }
    results[p.idx].action = action;
    plan.push({ idx: p.idx, row: p.row, action });
  }

  const createCount = plan.filter((p) => p.action === "create").length;
  if (!dry_run && createCount > 0) {
    const quota = await checkQuota(storeIdOf(req), "products", createCount);
    if (!quota.allowed) {
      res.status(quota.httpStatus).json({ error: quota.error });
      return;
    }
  }

  for (const p of plan) {
    const known = new Set(lookup.categories.keys());
    const missing = p.row.categories.filter((c) => !known.has(categoryKey(c)));
    if (missing.length) results[p.idx].new_categories = missing;
    if (dry_run || p.action === "unchanged") continue;
    const cats = await resolveCategories(admin, lookup, p.row.categories);
    let failure: unknown = cats.error;
    let code: string | undefined;
    if (!failure) {
      const existing = lookup.bySku.get(p.row.sku);
      if (existing) failure = (await updateProduct(admin, existing, p.row, cats.ids, user.id)).error;
      else {
        const created = await createProduct(admin, lookup, p.row, cats.ids, user.id);
        failure = created.error;
        code = created.code;
      }
    }
    if (failure || code) {
      req.log.warn({ row: p.idx + 1, err: failure }, "product import row failed");
      results[p.idx].action = "error";
      results[p.idx].errors = [{ code: code ?? "db_error", message: failure ? mapDbError(failure).body.error : "Could not generate a unique slug" }];
    }
  }

  const summary = { create: 0, update: 0, unchanged: 0, error: 0 };
  for (const r of results) summary[r.action] += 1;
  if (!dry_run) {
    writeAudit({ admin, req, actorId: user.id, action: "import_products", entityType: "product", entityId: null, details: { ...summary } });
  }
  res.json({ dry_run, summary, rows: results });
});
