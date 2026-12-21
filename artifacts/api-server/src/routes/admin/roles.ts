import { CreateStoreRoleBody, SaveStoreRoleBody } from "@workspace/api-zod";
import { Router, type Request, type Response } from "express";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { sendDbError } from "../../lib/db-error";
import { param } from "../../lib/param";
import { roleEditorEnabled } from "../../lib/rbac-flags";
import { readPermissionCatalog, readRoleTemplates } from "../../lib/rbac-catalog";
import { loadStoreRoles, requireRoleEditor, sendRoleDbError } from "../../lib/store-roles";

/**
 * #542 (docs/design-notes/rbac-v1.md §13.2, §8.1, §11.1, §14.3; S3, S15, S16, S20, S27, S33, S45): the permission
 * catalog, the role templates and the store's own roles. Reads need employees.view. Creating, saving and deleting a
 * role is the owner's (S3; the registry says OWNER and the database functions check it again with RB002), and only
 * while the role editor is on for the store (RBAC_ROLE_EDITOR): otherwise 404 feature_off. The database functions
 * write the audit rows (create_store_role, update_store_role, delete_store_role with the name and keys, S33).
 */
const router = Router();

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function roleId(req: Request, res: Response): string | null {
  const id = param(req, "id");
  if (id && UUID_REGEX.test(id)) return id;
  res.status(404).json({ error: "not_found" });
  return null;
}

router.get("/admin/permissions", requireTeam, guard("GET /admin/permissions"), async (req: Request, res: Response): Promise<void> => {
  const { data, error } = await readPermissionCatalog(req.storeId!);
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to read the permission catalog" });
    return;
  }
  res.status(200).json(data);
  return;
});

router.get("/admin/role-templates", requireTeam, guard("GET /admin/role-templates"), async (req: Request, res: Response): Promise<void> => {
  const { data, error } = await readRoleTemplates(req.storeId!);
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to read the role templates" });
    return;
  }
  res.status(200).json(data);
  return;
});

router.get("/admin/roles", requireTeam, guard("GET /admin/roles"), async (req: Request, res: Response): Promise<void> => {
  // §14.3: with the editor off the role picker offers only the default role.
  const { roles, error } = await loadStoreRoles(req.admin!, { onlyDefault: !roleEditorEnabled(req.storeId) });
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to read the store roles" });
    return;
  }
  res.status(200).json(roles);
  return;
});

router.post("/admin/roles", requireTeam, guard("POST /admin/roles"), requireRoleEditor, async (req: Request, res: Response): Promise<void> => {
  const parsed = CreateStoreRoleBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const { name, description, template_key: templateKey, source_role_id: sourceRoleId } = parsed.data;
  if (!name.trim()) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  // S16: exactly one source; the database refuses the same with RB016.
  if ((templateKey === undefined) === (sourceRoleId === undefined)) {
    res.status(400).json({ error: "invalid_source" });
    return;
  }
  const { data, error } = await req.admin!.rpc("create_store_role", {
    p_actor: req.user!.id,
    p_name: name,
    // The generated types say string; the function takes NULL for "none".
    p_description: (description ?? null) as string,
    p_template_key: (templateKey ?? null) as string,
    p_source_role_id: (sourceRoleId ?? null) as string,
  });
  if (error) {
    await sendRoleDbError(req, res, error, { logMessage: "create_store_role failed" });
    return;
  }
  res.status(201).json({ id: data });
  return;
});

router.put("/admin/roles/:id", requireTeam, guard("PUT /admin/roles/:id"), requireRoleEditor, async (req: Request, res: Response): Promise<void> => {
  const id = roleId(req, res);
  if (!id) return;
  const parsed = SaveStoreRoleBody.safeParse(req.body);
  if (!parsed.success || !parsed.data.name.trim()) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const { name, description, permissions } = parsed.data;
  // Unknown keys and an open set are the database's refusals (422 unknown_permission, invalid_permission_set, S45).
  const { data, error } = await req.admin!.rpc("save_store_role", {
    p_actor: req.user!.id,
    p_role_id: id,
    p_name: name,
    p_description: (description ?? null) as string,
    p_permissions: permissions,
  });
  if (error) {
    await sendRoleDbError(req, res, error, { roleId: id, logMessage: "save_store_role failed" });
    return;
  }
  // S20: the keys added and removed and the member count, for the confirmation of a role with members.
  const change = (data ?? {}) as { added?: string[]; removed?: string[]; member_count?: number };
  res.status(200).json({ added: change.added ?? [], removed: change.removed ?? [], member_count: change.member_count ?? 0 });
  return;
});

router.delete("/admin/roles/:id", requireTeam, guard("DELETE /admin/roles/:id"), requireRoleEditor, async (req: Request, res: Response): Promise<void> => {
  const id = roleId(req, res);
  if (!id) return;
  const { error } = await req.admin!.rpc("delete_store_role", { p_actor: req.user!.id, p_role_id: id });
  if (error) {
    // 409 role_is_default, or role_in_use with the members (S15).
    await sendRoleDbError(req, res, error, { roleId: id, logMessage: "delete_store_role failed" });
    return;
  }
  res.status(204).end();
  return;
});

export default router;
