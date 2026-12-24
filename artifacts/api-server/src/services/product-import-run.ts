/** Plans and applies one import request (#257): simple products and handle groups (variants). */
import { mapDbError } from "../lib/db-error";
import {
  decideAction, decideVariantAction, normalizeRow, validateGroup,
  type ImportRow, type RowAction, type RowIssue,
} from "./product-import";
import { createProduct, loadLookup, resolveCategories, updateProduct, type Lookup } from "./product-import-db";
import { isNewCategory } from "./product-import-categories";
import { attachOptions, createVariant, defaultVariantId, ensureOptions, updateVariant } from "../lib/inventory/product-import-variants";

type Admin = NonNullable<Express.Request["admin"]>;
export interface RowResult { row: number; sku: string | null; action: RowAction | "error"; errors: RowIssue[]; new_categories?: string[]; warnings?: RowIssue[] }
interface Item { idx: number; row: ImportRow; action: RowAction }
export interface Plan { results: RowResult[]; lookup: Lookup; units: Item[][]; createCount: number }

const fail = (r: RowResult, e: RowIssue) => { r.action = "error"; r.errors = [e]; };

export async function planImport(admin: Admin, rawRows: Array<Record<string, unknown>>): Promise<{ plan?: Plan; error?: unknown }> {
  const results: RowResult[] = rawRows.map((_, i) => ({ row: i + 1, sku: null, action: "error", errors: [] }));
  const parsed: Array<{ idx: number; row: ImportRow }> = [];
  const badHandles = new Set<string>();
  const seen = new Set<string>();
  rawRows.forEach((raw, idx) => {
    const { row, errors } = normalizeRow(raw);
    results[idx].sku = row?.sku ?? (typeof raw.sku === "string" ? raw.sku : null);
    if (!row) {
      results[idx].errors = errors;
      if (typeof raw.handle === "string" && raw.handle.trim()) badHandles.add(raw.handle.trim());
      return;
    }
    if (seen.has(row.sku)) { fail(results[idx], { code: "duplicate_sku", message: "sku appears more than once in the file" }); return; }
    seen.add(row.sku);
    parsed.push({ idx, row });
  });

  const { lookup, error } = await loadLookup(admin, parsed.map((p) => p.row));
  if (!lookup) return { error };

  const groups = new Map<string, Array<{ idx: number; row: ImportRow }>>();
  const singles: Array<{ idx: number; row: ImportRow }> = [];
  for (const p of parsed) {
    if (!p.row.handle) singles.push(p);
    else groups.set(p.row.handle, [...(groups.get(p.row.handle) ?? []), p]);
  }

  const units: Item[][] = [];
  for (const p of singles) {
    if (lookup.archivedSkus.has(p.row.sku)) { fail(results[p.idx], { code: "archived_product", message: "sku belongs to an archived product; restore it first" }); continue; }
    if (lookup.variantOnlySkus.has(p.row.sku)) { fail(results[p.idx], { code: "variant_sku", message: "sku belongs to a product variant; give the row a handle and options" }); continue; }
    const { action, errors } = decideAction(p.row, lookup.bySku.get(p.row.sku));
    if (errors.length) { results[p.idx].errors = errors; continue; }
    results[p.idx].action = action;
    units.push([{ idx: p.idx, row: p.row, action }]);
  }

  for (const [handle, members] of groups) {
    const issues = validateGroup(members.map((m) => m.row));
    const first = members[0];
    const existingProduct = lookup.bySku.get(first.row.sku);
    const groupIssue: RowIssue | null = badHandles.has(handle)
      ? { code: "group_invalid", message: "another row of this handle has errors; fix it first" }
      : issues.size ? { code: "group_invalid", message: "another row of this handle is invalid; fix it first" }
      : lookup.variantOnlySkus.has(first.row.sku) ? { code: "variant_sku_first", message: "the first row of a handle must be the product's main variant" } : null;
    const items: Item[] = [];
    let rowErrors = false;
    members.forEach((m, i) => {
      const res = results[m.idx];
      const own = issues.get(i) ?? (lookup.archivedSkus.has(m.row.sku) ? { code: "archived_product", message: "sku belongs to an archived product; restore it first" } : null)
        ?? (i > 0 && lookup.bySku.has(m.row.sku) ? { code: "sku_is_product", message: "sku already belongs to another product" } : null);
      const ex = i > 0 ? lookup.variantsBySku.get(m.row.sku) : undefined;
      const wrongProduct = ex && existingProduct && ex.productId !== existingProduct.productId;
      const decision = i === 0 ? decideAction(m.row, existingProduct) : decideVariantAction(m.row, ex);
      const err = own ?? (wrongProduct ? { code: "variant_other_product", message: "sku belongs to a variant of another product" } : null) ?? decision.errors[0] ?? groupIssue;
      if (err) { fail(res, err); rowErrors = true; return; }
      res.action = decision.action;
      items.push({ idx: m.idx, row: m.row, action: decision.action });
    });
    if (rowErrors) {
      members.forEach((m) => { if (results[m.idx].action !== "error") fail(results[m.idx], { code: "group_invalid", message: "another row of this handle has errors; fix it first" }); });
      continue;
    }
    units.push(items);
  }

  for (const unit of units) {
    const head = unit[0];
    const missing = head.row.categories.filter((c) => isNewCategory(lookup, c));
    if (missing.length) results[head.idx].new_categories = missing;
    if (head.row.extraCategories?.length) {
      results[head.idx].warnings = [{
        code: "extra_categories_ignored",
        message: `a product has one category: used "${head.row.categories[0]}", ignored ${head.row.extraCategories.map((c) => `"${c}"`).join(", ")}`,
      }];
    }
  }
  const createCount = units.filter((u) => u[0].action === "create").length; // plan quota counts products, not variants
  return { plan: { results, lookup, units, createCount } };
}

export async function applyImport(admin: Admin, plan: Plan, actorId: string, log: (obj: object, msg: string) => void): Promise<void> {
  const { results, lookup } = plan;
  for (const unit of plan.units) {
    const head = unit[0];
    const failAll = (e: unknown, code = "db_error", msg?: string) => {
      log({ row: head.idx + 1, err: e }, "product import row failed");
      for (const it of unit) fail(results[it.idx], { code, message: msg ?? mapDbError(e).body.error });
    };
    const hasOptionRows = unit.length > 1 || head.row.options.length > 0;
    if (head.action === "unchanged" && !hasOptionRows) continue;

    const cats = await resolveCategories(admin, lookup, head.row.categories);
    if (cats.error) { failAll(cats.error); continue; }
    const existing = lookup.bySku.get(head.row.sku);
    let productId = existing?.productId;
    let defaultId = existing?.variantId;
    if (head.action !== "unchanged") {
      if (existing) {
        const upd = await updateProduct(admin, existing, head.row, cats.ids, actorId);
        if (upd.error) { failAll(upd.error); continue; }
      } else {
        const created = await createProduct(admin, lookup, head.row, cats.ids, actorId);
        if (created.error || created.code || !created.id) { failAll(created.error, created.code ?? "db_error", created.code ? "Could not generate a unique slug" : undefined); continue; }
        productId = created.id;
        const dv = await defaultVariantId(admin, created.id);
        if (dv.error || !dv.id) { failAll(dv.error ?? new Error("no default variant")); continue; }
        defaultId = dv.id;
      }
    }
    if (!hasOptionRows || !productId || !defaultId) continue;

    const mainOpts = await ensureOptions(admin, productId, head.row.options);
    const mainAttach = mainOpts.error ? mainOpts : await attachOptions(admin, defaultId, mainOpts.valueIds);
    if (mainAttach.error) { failAll(mainAttach.error); continue; }

    for (const [i, it] of unit.slice(1).entries()) {
      if (it.action === "unchanged") continue;
      const opts = await ensureOptions(admin, productId, it.row.options);
      let e = opts.error;
      if (!e) {
        const ex = lookup.variantsBySku.get(it.row.sku);
        e = (ex ? await updateVariant(admin, ex, it.row, actorId) : await createVariant(admin, productId, it.row, opts.valueIds, i + 1, actorId)).error;
      }
      if (e) { log({ row: it.idx + 1, err: e }, "product import variant failed"); fail(results[it.idx], { code: "db_error", message: mapDbError(e).body.error }); }
    }
  }
}
