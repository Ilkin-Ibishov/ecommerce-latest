import { Router } from "express";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { validate } from "../../middlewares/validate";
import { CreateBrandSchema, UpdateBrandSchema, ReorderBrandsSchema } from "./schemas";
import { writeAudit } from "../../lib/audit";
import { auditLabel } from "../../lib/audit-label";
import { callAdminRpc, isStErrorCode, sendDbError } from "../../lib/db-error";
import { parsePaginationQuery } from "../../lib/pagination";
import { param } from "../../lib/param";
import { reportRequestError } from "../../lib/observability";

const router = Router();

function escapeLikeExact(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

// GET /admin/brands — paginated list ordered by sort_order asc
router.get("/admin/brands", requireTeam, guard("GET /admin/brands"), async (req, res): Promise<void> => {
  const parsed = parsePaginationQuery(req.query);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const { limit, offset, q } = parsed.data;
  const admin = req.admin!;
  let query = admin
    .from("brand_entries")
    .select("*", { count: "exact" });
  if (q) {
    query = query.ilike("name", `%${escapeLikeExact(q)}%`);
  }
  const { data, count, error } = await query
    .order("sort_order", { ascending: true })
    .order("id", { ascending: true })
    .range(offset, offset + limit - 1);

  if (error) {
    reportRequestError(req, error, "Failed to fetch brands");
    res.status(500).json({ error: "Failed to fetch brands" });
    return;
  }
  res.json({ items: data ?? [], total: count ?? 0 });
});

// POST /admin/brands — create with auto sort_order, 409 on duplicate name
router.post("/admin/brands", requireTeam, guard("POST /admin/brands"), validate(CreateBrandSchema), async (req, res): Promise<void> => {
  const admin = req.admin!;
  const body = req.validatedBody as {
    name: string;
    logo_url: string;
    sort_order?: number;
    is_active?: boolean;
  };

  // Check duplicate name (case-insensitive)
  const { data: existing } = await admin
    .from("brand_entries")
    .select("id")
    .ilike("name", escapeLikeExact(body.name))
    .limit(1);

  if (existing && existing.length > 0) {
    res.status(409).json({ error: "Brand name already exists" });
    return;
  }

  // Determine sort_order: use provided value, or auto-assign max+1
  let sortOrder: number;
  if (body.sort_order != null) {
    sortOrder = body.sort_order;
  } else {
    const { data: maxRow } = await admin
      .from("brand_entries")
      .select("sort_order")
      .order("sort_order", { ascending: false })
      .limit(1);

    sortOrder = maxRow && maxRow.length > 0 ? maxRow[0].sort_order + 1 : 0;
  }

  const { data, error } = await admin
    .from("brand_entries")
    .insert({
      name: body.name,
      logo_url: body.logo_url,
      sort_order: sortOrder,
      is_active: body.is_active ?? true,
    })
    .select("id")
    .single();

  if (error || !data) {
    sendDbError(req, res, error ?? new Error("Failed to create brand"));
    return;
  }

  writeAudit({
    admin,
    req,
    actorId: req.user!.id,
    action: "create_brand",
    entityType: "brand",
    entityId: data.id,
    details: { name: body.name, logo_url: body.logo_url, sort_order: sortOrder },
  });

  res.status(201).json({ id: data.id });
});

// PATCH /admin/brands/reorder — bulk reorder (registered BEFORE /:id)
router.patch("/admin/brands/reorder", requireTeam, guard("PATCH /admin/brands/reorder"), validate(ReorderBrandsSchema), async (req, res): Promise<void> => {
  const admin = req.admin!;
  const body = req.validatedBody as { ids: string[] };

  // Fetch all existing brand IDs
  const { data: allBrands, error: fetchError } = await admin
    .from("brand_entries")
    .select("id");

  if (fetchError) {
    reportRequestError(req, fetchError, "Failed to fetch brands");
    res.status(500).json({ error: "Failed to fetch brands" });
    return;
  }

  const existingIds = new Set((allBrands ?? []).map((b) => b.id));

  // Validate completeness: all provided IDs must exist
  for (const id of body.ids) {
    if (!existingIds.has(id)) {
      res.status(400).json({ error: `Brand ID ${id} does not exist` });
      return;
    }
  }

  // All existing brand IDs must be included in the request
  if (body.ids.length !== existingIds.size) {
    res.status(400).json({ error: "Request must include all brand IDs" });
    return;
  }

  const { error: reorderError } = await callAdminRpc(admin, "admin_reorder_brands", {
    p_ids: body.ids,
  });
  if (reorderError) {
    if (isStErrorCode(reorderError, "ST018")) {
      res.status(400).json({ error: "Request must include all brand IDs" });
      return;
    }
    reportRequestError(req, reorderError, "Failed to update sort order");
    res.status(500).json({ error: "Failed to update sort order" });
    return;
  }

  writeAudit({
    admin,
    req,
    actorId: req.user!.id,
    action: "reorder_brands",
    entityType: "brand",
    details: { ids: body.ids },
  });

  res.json({ success: true });
});

// PATCH /admin/brands/:id — partial update, 409 on name conflict, 404 if missing
router.patch("/admin/brands/:id", requireTeam, guard("PATCH /admin/brands/:id"), validate(UpdateBrandSchema), async (req, res): Promise<void> => {
  const admin = req.admin!;
  const raw = param(req, "id");
  const body = req.validatedBody as {
    name?: string;
    logo_url?: string;
    sort_order?: number;
    is_active?: boolean;
  };

  // Check the brand exists
  const { data: brand, error: findErr } = await admin
    .from("brand_entries")
    .select("id")
    .eq("id", raw)
    .maybeSingle();

  if (findErr) {
    sendDbError(req, res, findErr);
    return;
  }
  if (!brand) {
    res.status(404).json({ error: "Brand not found" });
    return;
  }

  // Check duplicate name (case-insensitive), excluding current entry
  if (body.name != null) {
    const { data: conflict } = await admin
      .from("brand_entries")
      .select("id")
      .ilike("name", escapeLikeExact(body.name))
      .neq("id", raw)
      .limit(1);

    if (conflict && conflict.length > 0) {
      res.status(409).json({ error: "Brand name already exists" });
      return;
    }
  }

  // Build update payload — only include defined fields
  const updatePayload: { name?: string; logo_url?: string; sort_order?: number; is_active?: boolean } = {};
  if (body.name != null) updatePayload.name = body.name;
  if (body.logo_url != null) updatePayload.logo_url = body.logo_url;
  if (body.sort_order != null) updatePayload.sort_order = body.sort_order;
  if (body.is_active != null) updatePayload.is_active = body.is_active;

  const { error } = await admin
    .from("brand_entries")
    .update(updatePayload)
    .eq("id", raw);

  if (error) {
    sendDbError(req, res, error);
    return;
  }

  writeAudit({
    admin,
    req,
    actorId: req.user!.id,
    action: "update_brand",
    entityType: "brand",
    entityId: raw,
    details: updatePayload,
  });

  res.json({ success: true });
});

// DELETE /admin/brands/:id — remove, 404 if missing
router.delete("/admin/brands/:id", requireTeam, guard("DELETE /admin/brands/:id"), async (req, res): Promise<void> => {
  const admin = req.admin!;
  const raw = param(req, "id");

  // Check the brand exists
  const { data: brand, error: findErr } = await admin
    .from("brand_entries")
    .select("id")
    .eq("id", raw)
    .maybeSingle();

  if (findErr) {
    sendDbError(req, res, findErr);
    return;
  }
  if (!brand) {
    res.status(404).json({ error: "Brand not found" });
    return;
  }

  // #652: keep the name; the row is gone once the delete succeeds.
  const label = await auditLabel(admin, "brand", raw);
  const { error } = await admin
    .from("brand_entries")
    .delete()
    .eq("id", raw);

  if (error) {
    sendDbError(req, res, error);
    return;
  }

  writeAudit({
    admin,
    req,
    actorId: req.user!.id,
    action: "delete_brand",
    entityType: "brand",
    entityId: raw,
    details: { label },
  });

  res.json({ success: true });
});

export default router;
