import { Router, type Request, type Response } from "express";
import { PERMISSIONS } from "@workspace/common";
import { requireTeam, guard, can } from "../../middlewares/requireTeam";
import { roleEditorEnabled } from "../../lib/rbac-flags";

const router = Router();

/**
 * #538 (docs/design-notes/rbac-v1.md §13.1, §9.5): the signed-in team member's session for the admin UI. The owner
 * gets every key; an employee the keys of their store role. Read on every request, like every team route (§9.6).
 */
router.get("/admin/me", requireTeam, guard("GET /admin/me"), (req: Request, res: Response): void => {
  res.json({
    role: req.userRole,
    user_id: req.user!.id,
    store_role: req.storeRole ?? null,
    permissions: PERMISSIONS.filter((p) => can(req, p)),
    features: { role_editor: roleEditorEnabled(req.storeId) },
  });
});

export default router;
