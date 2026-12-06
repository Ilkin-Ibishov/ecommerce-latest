import { Router, type Request, type Response } from "express";
import { CreateBundleBody, UpdateBundleBody } from "@workspace/api-zod";
import { requireStaffOrAdmin, ownerOnly } from "../../middlewares/requireStaffOrAdmin";
import { writeAudit } from "../../lib/audit";
import { callAdminRpc, isStErrorCode, sendDbError } from "../../lib/db-error";
import { escapeIlike, parsePaginationQuery } from "../../lib/pagination";

// Owner edits bundles (M3 spec §10). Staff read them through GET /admin/counter/bundles.
const router = Router();

type Lines = { variant_id: string; quantity: number }[];
type LineCheckResult = { validationError: string } | { dbError: unknown } | null;

async function validateLineVariants(req: Request, lines: Lines): Promise<LineCheckResult> {
  const variantIds = [...new Set(lines.map((l) => l.variant_id))];
  if (variantIds.length === 0) return null;
  const { data: existing, error } = await req.admin!
    .from("product_variants")
    .select("id")
    .in("id", variantIds);
  if (error) return { dbError: error };
  const found = new Set((existing ?? []).map((v) => v.id));
  const missing = variantIds.filter((vid) => !found.has(vid));
  if (missing.length > 0) {
    return { validationError: `Unknown variant_id(s): ${missing.join(", ")}` };
  }
  return null;
}

function sendLineErr(req: Request, res: Response, err: NonNullable<LineCheckResult>): void {
  if ("validationError" in err) {
    res.status(400).json({ error: err.validationError });
    return;
  }
  sendDbError(req, res, err.dbError);
}

const wholeUnits = (lines: Lines) => lines.every((l) => Number.isInteger(l.quantity));
const hasDuplicateVariants = (lines: Lines) =>
  new Set(lines.map((l) => l.variant_id)).size !== lines.length;

router.get("/admin/bundles", requireStaffOrAdmin, ownerOnly, async (req: Request, res: Response): Promise<void> => {
  const parsed = parsePaginationQuery(req.query);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const { limit, offset, q } = parsed.data;
  let query = req.admin!
    .from("bundles")
    .select("id, name, bundle_price, is_active, bundle_lines ( variant_id, quantity, product_variants ( sku, products ( product_translations ( lang_code, title ) ) ) )", { count: "exact" });
  if (q) {
    query = query.ilike("name", `%${escapeIlike(q)}%`);
  }
  const { data, count, error } = await query
    .order("name", { ascending: true })
    .order("id", { ascending: true })
    .range(offset, offset + limit - 1);
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  res.json({ items: data ?? [], total: count ?? 0 });
});

router.post("/admin/bundles", requireStaffOrAdmin, ownerOnly, async (req: Request, res: Response): Promise<void> => {
  const parsed = CreateBundleBody.safeParse(req.body);
  if (!parsed.success || !wholeUnits(parsed.data.lines) || hasDuplicateVariants(parsed.data.lines)) {
    res.status(400).json({ error: "Invalid bundle" });
    return;
  }
  const { lines, ...fields } = parsed.data;
  const variantErr = await validateLineVariants(req, lines);
  if (variantErr) {
    sendLineErr(req, res, variantErr);
    return;
  }
  const { data: bundleId, error } = await callAdminRpc(req.admin!, "admin_save_bundle", {
    p_bundle_id: null,
    p_name: fields.name,
    p_bundle_price: fields.bundle_price ?? null,
    p_is_active: fields.is_active ?? true,
    p_actor_id: req.user!.id,
    p_lines: lines,
  });
  if (error || typeof bundleId !== "string") {
    sendDbError(req, res, error ?? new Error("Insert failed"));
    return;
  }
  writeAudit({ admin: req.admin!, req, actorId: req.user!.id, action: "create_bundle", entityType: "bundle", entityId: bundleId, details: parsed.data });
  res.status(201).json({ id: bundleId });
});

router.put("/admin/bundles/:id", requireStaffOrAdmin, ownerOnly, async (req: Request, res: Response): Promise<void> => {
  const parsed = UpdateBundleBody.safeParse(req.body);
  if (!parsed.success || !wholeUnits(parsed.data.lines) || hasDuplicateVariants(parsed.data.lines)) {
    res.status(400).json({ error: "Invalid bundle" });
    return;
  }
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { lines, ...fields } = parsed.data;
  const variantErr = await validateLineVariants(req, lines);
  if (variantErr) {
    sendLineErr(req, res, variantErr);
    return;
  }
  const { error } = await callAdminRpc(req.admin!, "admin_save_bundle", {
    p_bundle_id: id,
    p_name: fields.name,
    p_bundle_price: fields.bundle_price ?? null,
    p_is_active: fields.is_active ?? true,
    p_actor_id: req.user!.id,
    p_lines: lines,
  });
  if (error) {
    if (isStErrorCode(error, "ST016")) {
      res.status(404).json({ error: "Bundle not found" });
      return;
    }
    sendDbError(req, res, error);
    return;
  }
  writeAudit({ admin: req.admin!, req, actorId: req.user!.id, action: "update_bundle", entityType: "bundle", entityId: id, details: parsed.data });
  res.json({ id });
});

// Deactivate rather than delete: past sales reference the bundle.
router.delete("/admin/bundles/:id", requireStaffOrAdmin, ownerOnly, async (req: Request, res: Response): Promise<void> => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { data, error } = await req.admin!.from("bundles")
    .update({ is_active: false, updated_at: new Date().toISOString() }).eq("id", id).select("id");
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  if (!data?.length) {
    res.status(404).json({ error: "Bundle not found" });
    return;
  }
  writeAudit({ admin: req.admin!, req, actorId: req.user!.id, action: "deactivate_bundle", entityType: "bundle", entityId: id, details: {} });
  res.json({ id });
});

export default router;
