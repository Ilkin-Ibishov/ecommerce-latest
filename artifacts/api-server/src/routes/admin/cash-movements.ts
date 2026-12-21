import { Router, type Request, type Response } from "express";
import { RecordCashMovementBody, ReverseCashMovementBody } from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { sendDbError } from "../../lib/db-error";
import { idParam, limitOf, runCashRpc } from "./cash-shared";

// S7 non-sale cash movements: top-ups, owner take-outs and deposits handed back (design note §3, rules §6).
// The list is the owner's: a seller's count stays blind.
const router = Router();

router.get("/admin/cash/movements", requireTeam, guard("GET /admin/cash/movements"), async (req: Request, res: Response): Promise<void> => {
  const { data, error } = await req.admin!.from("cash_movements")
    .select("id, kind, amount, reason, reservation_id, reverses_id, created_at, person:users!cash_movements_person_id_fkey ( full_name ), actor:users!cash_movements_actor_id_fkey ( full_name )")
    .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(limitOf(req));
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  res.json({ items: data ?? [] });
});

router.post("/admin/cash/movements", requireTeam, guard("POST /admin/cash/movements"), async (req: Request, res: Response): Promise<void> => {
  const parsed = RecordCashMovementBody.safeParse(req.body);
  if (!parsed.success || parsed.data.reason.trim() === "") {
    res.status(400).json({ error: "invalid_cash_movement" });
    return;
  }
  const { kind, amount, reason, person_id, reservation_id, client_key } = parsed.data;
  await runCashRpc(req, res, "record_cash_movement", {
    p_kind: kind, p_amount: amount, p_reason: reason.trim(), p_person_id: person_id,
    p_reservation_id: reservation_id ?? null, p_client_key: client_key ?? null,
  }, { action: `cash_${kind}`, entityType: "cash_movement", details: { amount, person_id, reservation_id: reservation_id ?? null } }, 201);
});

router.post("/admin/cash/movements/:id/reverse", requireTeam, guard("POST /admin/cash/movements/:id/reverse"), async (req: Request, res: Response): Promise<void> => {
  const id = idParam(req, res);
  if (!id) return;
  const parsed = ReverseCashMovementBody.safeParse(req.body);
  if (!parsed.success || parsed.data.reason.trim() === "") {
    res.status(400).json({ error: "reason_required" });
    return;
  }
  await runCashRpc(req, res, "reverse_cash_movement", { p_id: id, p_reason: parsed.data.reason.trim() },
    { action: "reverse_cash_movement", entityType: "cash_movement", entityId: id, details: { reason: parsed.data.reason.trim() } }, 201);
});

export default router;
