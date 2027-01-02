import { Router, type Request, type Response } from "express";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { staffEarningsGate } from "../../middlewares/staff-earnings-gate";

// #958: the EARN routes named in docs/design-notes/earn-01.md. Later slices fill the bodies.
// While the store switch is off, staffEarningsGate answers 404 { error: "not_found" } before the permission check.
const router = Router();

function notBuilt(_req: Request, res: Response): void {
  res.status(501).json({ error: "not_implemented" });
}

router.get("/admin/team/results", requireTeam, staffEarningsGate, guard("GET /admin/team/results"), notBuilt);
router.get("/admin/team/bonuses", requireTeam, staffEarningsGate, guard("GET /admin/team/bonuses"), notBuilt);
router.get("/admin/team/bonus-rules", requireTeam, staffEarningsGate, guard("GET /admin/team/bonus-rules"), notBuilt);
router.get("/admin/me/results", requireTeam, staffEarningsGate, guard("GET /admin/me/results"), notBuilt);

export default router;
