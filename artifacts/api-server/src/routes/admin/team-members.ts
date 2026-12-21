import { AssignStoreRoleBody, RenameTeamMemberBody } from "@workspace/api-zod";
import { Router, type Request, type Response } from "express";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { sendDbError } from "../../lib/db-error";
import { param } from "../../lib/param";
import { writeAudit } from "../../lib/audit";
import { assertTeamAction, findTeamMember } from "../../lib/team-members";

/**
 * #542 (docs/design-notes/rbac-v1.md §13.3, §11; S24): give a seller another store role, rename a seller or courier.
 * Both need employees.manage. A holder who is not the owner acts within the subset rule of §11.2, which the database
 * checks (assign_store_role; rbac_assert_team_change for the rename) and the API maps to the §13.4 errors.
 */
const router = Router();

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function userId(req: Request, res: Response): string | null {
  const id = param(req, "id");
  if (id && UUID_REGEX.test(id)) return id;
  res.status(404).json({ error: "not_found" });
  return null;
}

// Seller → seller only (RB020 target_not_staff otherwise). Sessions stay: the new keys apply on the next request (§9.6).
router.put("/admin/users/:id/store-role", requireTeam, guard("PUT /admin/users/:id/store-role"), async (req: Request, res: Response): Promise<void> => {
  const id = userId(req, res);
  if (!id) return;
  const parsed = AssignStoreRoleBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const storeRoleId = parsed.data.store_role_id;
  // The database checks §11.2 and writes the audit row (assign_store_role, with the old and new role names).
  const { data: oldRoleId, error } = await req.admin!.rpc("assign_store_role", {
    p_actor: req.user!.id,
    p_user: id,
    p_role_id: storeRoleId,
  });
  if (error) {
    sendDbError(req, res, error, { logMessage: "assign_store_role failed" });
    return;
  }
  res.status(200).json({ old_store_role_id: oldRoleId ?? null, store_role_id: storeRoleId });
  return;
});

// S24: the name only; the phone is not editable in v1.
router.patch("/admin/users/:id", requireTeam, guard("PATCH /admin/users/:id"), async (req: Request, res: Response): Promise<void> => {
  const id = userId(req, res);
  if (!id) return;
  const parsed = RenameTeamMemberBody.safeParse(req.body);
  const fullName = parsed.success ? parsed.data.full_name.trim() : "";
  if (!fullName) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const db = req.admin!;
  const found = await findTeamMember(db, id);
  if (found.error) {
    sendDbError(req, res, found.error, { logMessage: "Failed to find the member to rename" });
    return;
  }
  if (found.owner) {
    res.status(403).json({ error: "cannot_demote_admin" });
    return;
  }
  if (!found.member) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  const check = await assertTeamAction(db, req.user!.id, found.member);
  if (check.error) {
    sendDbError(req, res, check.error, { logMessage: "rbac_assert_team_change failed for a rename" });
    return;
  }
  const { error: writeErr } = await db.from("users").update({ full_name: fullName }).eq("id", id);
  if (writeErr) {
    sendDbError(req, res, writeErr, { logMessage: "Failed to rename the member" });
    return;
  }
  writeAudit({
    admin: db, req, actorId: req.user!.id, action: "rename_team_member", entityType: "user", entityId: id,
    details: { old_name: found.member.full_name, new_name: fullName },
  });
  res.status(200).json({ id, full_name: fullName });
  return;
});

export default router;
