import { CreateSupplierBody, UpdateSupplierBody } from "@workspace/api-zod";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { auditLabel } from "../../lib/audit-label";
import { sendDbError } from "../../lib/db-error";
import { escapeIlike, parsePaginationQuery, quotePostgrestValue } from "../../lib/pagination";

const router = Router();

// Shapes come from the OpenAPI spec (generated). The name rules the handler always enforced
// (trimmed, not empty) are added here.
const createSupplierSchema = CreateSupplierBody.extend({
  name: z.string().trim().min(1, "Supplier name is required"),
});

const updateSupplierSchema = UpdateSupplierBody.extend({
  name: z.string().trim().min(1, "Supplier name cannot be empty").optional(),
});

function paramId(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? (raw[0] ?? "") : (raw ?? "");
}

// GET /admin/suppliers
router.get("/admin/suppliers", requireTeam, guard("GET /admin/suppliers"), async (req: Request, res: Response): Promise<void> => {
  const parsed = parsePaginationQuery(req.query);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const { limit, offset, q } = parsed.data;
  const admin = req.admin!;
  let query = admin
    .from("suppliers")
    .select("id, name, contact_info, notes, is_active, created_at, updated_at", { count: "exact" });
  if (req.query.active === "true") {
    query = query.eq("is_active", true);
  } else if (req.query.active === "false") {
    query = query.eq("is_active", false);
  }
  if (q) {
    const term = quotePostgrestValue(`%${escapeIlike(q)}%`);
    query = query.or(`name.ilike.${term},contact_info.ilike.${term}`);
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

// GET /admin/suppliers/:id
router.get("/admin/suppliers/:id", requireTeam, guard("GET /admin/suppliers/:id"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const id = paramId(req.params.id);
  const { data, error } = await admin
    .from("suppliers")
    .select("id, name, contact_info, notes, is_active, created_at, updated_at")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    sendDbError(req, res, error);
    return;
  }
  if (!data) {
    res.status(404).json({ error: "Supplier not found" });
    return;
  }
  res.json(data);
});

// POST /admin/suppliers
router.post("/admin/suppliers", requireTeam, guard("POST /admin/suppliers"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const parsed = createSupplierSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Supplier name is required" });
    return;
  }

  const { name, contact_info, notes, is_active } = parsed.data;

  const { data, error } = await admin
    .from("suppliers")
    .insert({
      name,
      contact_info: contact_info ? contact_info.trim() || null : null,
      notes: notes ? notes.trim() || null : null,
      is_active: is_active !== undefined ? is_active : true,
    })
    .select("id, name, contact_info, notes, is_active, created_at, updated_at")
    .single();

  if (error || !data) {
    sendDbError(req, res, error ?? new Error("Failed to create supplier"));
    return;
  }

  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "create_supplier",
    entityType: "supplier",
    entityId: data.id,
    details: parsed.data,
  });
  res.status(201).json(data);
});

// PATCH /admin/suppliers/:id
router.patch("/admin/suppliers/:id", requireTeam, guard("PATCH /admin/suppliers/:id"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const id = paramId(req.params.id);
  const parsed = updateSupplierSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid supplier payload" });
    return;
  }

  const { name, contact_info, notes, is_active } = parsed.data;
  const updates: {
    updated_at: string;
    name?: string;
    contact_info?: string | null;
    notes?: string | null;
    is_active?: boolean;
  } = { updated_at: new Date().toISOString() };
  if (name !== undefined) updates.name = name;
  if (contact_info !== undefined) updates.contact_info = contact_info ? contact_info.trim() || null : null;
  if (notes !== undefined) updates.notes = notes ? notes.trim() || null : null;
  if (is_active !== undefined) updates.is_active = is_active;

  const { data, error } = await admin
    .from("suppliers")
    .update(updates)
    .eq("id", id)
    .select("id, name, contact_info, notes, is_active, created_at, updated_at")
    .maybeSingle();

  if (error) {
    sendDbError(req, res, error);
    return;
  }
  if (!data) {
    res.status(404).json({ error: "Supplier not found" });
    return;
  }

  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "update_supplier",
    entityType: "supplier",
    entityId: id,
    details: updates,
  });
  res.json(data);
});

// DELETE /admin/suppliers/:id (Admin only)
router.delete("/admin/suppliers/:id", requireTeam, guard("DELETE /admin/suppliers/:id"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const id = paramId(req.params.id);

  const { data: refs, error: refErr } = await admin
    .from("goods_receipts")
    .select("id")
    .eq("supplier_id", id)
    .limit(1);
  if (refErr) {
    sendDbError(req, res, refErr);
    return;
  }
  if (refs && refs.length > 0) {
    res.status(409).json({
      error: "Cannot delete a supplier with goods receipts. Deactivate it instead.",
      code: "supplier_in_use",
    });
    return;
  }

  // #652: keep the name; the row is gone once the delete succeeds.
  const label = await auditLabel(admin, "supplier", id);
  const { data: deleted, error } = await admin
    .from("suppliers")
    .delete()
    .eq("id", id)
    .select("id");
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  if (!deleted || deleted.length === 0) {
    res.status(404).json({ error: "Supplier not found" });
    return;
  }

  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "delete_supplier",
    entityType: "supplier",
    entityId: id,
    details: { label },
  });
  res.json({ success: true });
});

export default router;
