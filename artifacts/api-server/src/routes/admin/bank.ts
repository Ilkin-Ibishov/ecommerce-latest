import { Router, type Request, type Response } from "express";
import {
  RecordBankCheckBody, RecordBankMovementBody, RecordBankPayoutBody, ReverseBankMovementBody, ReverseBankPayoutBody,
  SetBankSettingsBody, StartBankBody,
} from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { idParam, runCashRpc } from "./cash-shared";
import { dayOf } from "./money";

// S8 bank (docs/archive/tasks/s8-money-page.md AC 4-10, rules §6 bank): owner only. The database keeps the expected balance,
// the card days and the commission; these routes only check the shape, call it and write the audit line.
const router = Router();

router.get("/admin/bank", requireTeam, guard("GET /admin/bank"), async (req: Request, res: Response): Promise<void> => {
  await runCashRpc(req, res, "bank_state", {}, null);
});

router.post("/admin/bank/start", requireTeam, guard("POST /admin/bank/start"), async (req: Request, res: Response): Promise<void> => {
  const parsed = StartBankBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "bank_state" });
    return;
  }
  await runCashRpc(req, res, "start_bank", { p_balance: parsed.data.balance },
    { action: "start_bank", entityType: "bank_check", details: { balance: parsed.data.balance } }, 201);
});

router.put("/admin/bank/settings", requireTeam, guard("PUT /admin/bank/settings"), async (req: Request, res: Response): Promise<void> => {
  const parsed = SetBankSettingsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_commission_rate" });
    return;
  }
  await runCashRpc(req, res, "set_bank_commission", { p_pct: parsed.data.commission_pct },
    { action: "set_bank_commission", entityType: "bank_settings", details: { commission_pct: parsed.data.commission_pct } });
});

router.post("/admin/bank/payouts", requireTeam, guard("POST /admin/bank/payouts"), async (req: Request, res: Response): Promise<void> => {
  const parsed = RecordBankPayoutBody.safeParse(req.body);
  const days = parsed.success ? parsed.data.days.map(dayOf) : [];
  if (!parsed.success || days.length === 0 || days.some((d) => d === null)) {
    res.status(400).json({ error: "invalid_bank_payout" });
    return;
  }
  const { received_amount, client_key } = parsed.data;
  await runCashRpc(req, res, "record_bank_payout", { p_days: days, p_received: received_amount, p_client_key: client_key ?? null },
    { action: "record_bank_payout", entityType: "bank_payout", details: { days, received_amount } }, 201);
});

router.post("/admin/bank/payouts/:id/reverse", requireTeam, guard("POST /admin/bank/payouts/:id/reverse"), async (req: Request, res: Response): Promise<void> => {
  const id = idParam(req, res);
  if (!id) return;
  const parsed = ReverseBankPayoutBody.safeParse(req.body);
  if (!parsed.success || parsed.data.reason.trim() === "") {
    res.status(400).json({ error: "reason_required" });
    return;
  }
  await runCashRpc(req, res, "reverse_bank_payout", { p_id: id, p_reason: parsed.data.reason.trim() },
    { action: "reverse_bank_payout", entityType: "bank_payout", entityId: id, details: { reason: parsed.data.reason.trim() } }, 201);
});

router.post("/admin/bank/movements", requireTeam, guard("POST /admin/bank/movements"), async (req: Request, res: Response): Promise<void> => {
  const parsed = RecordBankMovementBody.safeParse(req.body);
  if (!parsed.success || parsed.data.reason.trim() === "") {
    res.status(400).json({ error: "invalid_bank_movement" });
    return;
  }
  const { kind, amount, reason, client_key } = parsed.data;
  await runCashRpc(req, res, "record_bank_movement", {
    p_kind: kind, p_amount: amount, p_reason: reason.trim(), p_client_key: client_key ?? null,
  }, { action: `bank_${kind}`, entityType: "bank_movement", details: { amount } }, 201);
});

router.post("/admin/bank/movements/:id/reverse", requireTeam, guard("POST /admin/bank/movements/:id/reverse"), async (req: Request, res: Response): Promise<void> => {
  const id = idParam(req, res);
  if (!id) return;
  const parsed = ReverseBankMovementBody.safeParse(req.body);
  if (!parsed.success || parsed.data.reason.trim() === "") {
    res.status(400).json({ error: "reason_required" });
    return;
  }
  await runCashRpc(req, res, "reverse_bank_movement", { p_id: id, p_reason: parsed.data.reason.trim() },
    { action: "reverse_bank_movement", entityType: "bank_movement", entityId: id, details: { reason: parsed.data.reason.trim() } }, 201);
});

router.post("/admin/bank/checks", requireTeam, guard("POST /admin/bank/checks"), async (req: Request, res: Response): Promise<void> => {
  const parsed = RecordBankCheckBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_bank_check" });
    return;
  }
  const { actual_balance, reason, note } = parsed.data;
  await runCashRpc(req, res, "record_bank_check", { p_actual: actual_balance, p_reason: reason ?? null, p_note: note ?? null },
    { action: "record_bank_check", entityType: "bank_check", details: { actual_balance, reason: reason ?? null } }, 201);
});

export default router;
