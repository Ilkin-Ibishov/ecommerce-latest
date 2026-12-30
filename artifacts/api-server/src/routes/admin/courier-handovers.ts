import { Router, type Request, type Response } from "express";
import { RecordCourierHandoverBody, ReopenCourierHandoverBody, WriteOffCourierDebtBody } from "@workspace/api-zod";
import { requireTeam, guard, can } from "../../middlewares/requireTeam";
import { sendDbError } from "../../lib/db-error";
import { loadCourierHeld } from "../../lib/courier-held";
import { hideWithout, idParam, limitOf, runCashRpc } from "./cash-shared";

// S7 courier hand-over (design note §3, rules §6 courier settlement, issue #280): the owner or a seller takes a
// courier's cash for delivered orders; a seller's hand-over waits for the owner. Courier debt is never customer debt.
const router = Router();

const HANDOVER_STATUSES = new Set(["waiting_owner", "confirmed", "reopened"]);

router.get("/admin/couriers/cash", requireTeam, guard("GET /admin/couriers/cash"), async (req: Request, res: Response): Promise<void> => {
  // ?held=1: what each courier still holds for delivered orders, in one database call.
  if (req.query.held === "1") {
    const held = await loadCourierHeld(req.admin!, req.user!.id);
    if (held.error) {
      sendDbError(req, res, held.error);
      return;
    }
    res.json(held.data);
    return;
  }
  const { data, error } = await req.admin!.rpc("courier_cash_debts", { p_store_id: req.admin!.storeId });
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  const items = [...(data ?? [])].sort((a, b) => a.full_name.localeCompare(b.full_name));
  // Rules §6 (PR #307): money.view sees the debts (#538 §9.2); anyone else gets the couriers to pick from.
  res.json({ items: can(req, "money.view") ? items : items.map(({ courier_id, full_name, phone }) => ({ courier_id, full_name, phone })) });
});

router.get("/admin/couriers/:id/orders-to-settle", requireTeam, guard("GET /admin/couriers/:id/orders-to-settle"), async (req: Request, res: Response): Promise<void> => {
  const id = idParam(req, res);
  if (!id) return;
  const { data, error } = await req.admin!.rpc("courier_orders_to_settle", { p_courier_id: id, p_session_user: req.user!.id });
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  res.json({ items: data ?? [] });
});

router.post("/admin/couriers/:id/debt-write-offs", requireTeam, guard("POST /admin/couriers/:id/debt-write-offs"), async (req: Request, res: Response): Promise<void> => {
  const id = idParam(req, res);
  if (!id) return;
  const parsed = WriteOffCourierDebtBody.safeParse(req.body);
  if (!parsed.success || parsed.data.reason.trim() === "") {
    res.status(400).json({ error: "invalid_courier_write_off" });
    return;
  }
  const { amount } = parsed.data;
  const reason = parsed.data.reason.trim();
  await runCashRpc(req, res, "write_off_courier_debt", { p_courier_id: id, p_amount: amount, p_reason: reason },
    { action: "write_off_courier_debt", entityType: "user", entityId: id, details: { amount, reason } }, 201);
});

router.get("/admin/courier-handovers", requireTeam, guard("GET /admin/courier-handovers"), async (req: Request, res: Response): Promise<void> => {
  const status = typeof req.query.status === "string" ? req.query.status : "";
  if (status && !HANDOVER_STATUSES.has(status)) {
    res.status(400).json({ error: "invalid_status" });
    return;
  }
  let query = req.admin!.from("courier_handovers")
    .select("id, status, accepted_at, expected_cash, cash_amount, card_amount, shortfall, debt_paid, extra_amount, note, confirmed_at, reopened_at, reopen_reason, courier:users!courier_handovers_courier_id_fkey ( id, full_name ), accepted_by_user:users!courier_handovers_accepted_by_fkey ( full_name ), courier_handover_orders ( order_id, method, cash_expected, card_amount, active )")
    .order("accepted_at", { ascending: false }).order("id", { ascending: false }).limit(limitOf(req));
  if (status) query = query.eq("status", status);
  const { data, error } = await query;
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  res.json({ items: data ?? [] });
});

router.post("/admin/courier-handovers", requireTeam, guard("POST /admin/courier-handovers"), async (req: Request, res: Response): Promise<void> => {
  const parsed = RecordCourierHandoverBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_courier_handover" });
    return;
  }
  const { courier_id, orders, cash_amount, note, client_key } = parsed.data;
  await runCashRpc(req, res, "record_courier_handover", {
    p_courier_id: courier_id, p_orders: orders, p_cash_amount: cash_amount,
    p_note: note?.trim() ? note.trim() : null, p_client_key: client_key ?? null,
  }, { action: "record_courier_handover", entityType: "courier_handover", details: { courier_id, orders: orders.length, cash_amount } }, 201,
  // Rules §6: a courier's debt needs money.view. Without it the caller knows the cash they took and what was short.
  hideWithout(req, "money.view", ["courier_balance", "debt_paid", "extra_amount"]));
});

router.post("/admin/courier-handovers/:id/confirm", requireTeam, guard("POST /admin/courier-handovers/:id/confirm"), async (req: Request, res: Response): Promise<void> => {
  const id = idParam(req, res);
  if (!id) return;
  await runCashRpc(req, res, "confirm_courier_handover", { p_id: id },
    { action: "confirm_courier_handover", entityType: "courier_handover", entityId: id });
});

router.post("/admin/courier-handovers/:id/reopen", requireTeam, guard("POST /admin/courier-handovers/:id/reopen"), async (req: Request, res: Response): Promise<void> => {
  const id = idParam(req, res);
  if (!id) return;
  const parsed = ReopenCourierHandoverBody.safeParse(req.body);
  if (!parsed.success || parsed.data.reason.trim() === "") {
    res.status(400).json({ error: "reason_required" });
    return;
  }
  const reason = parsed.data.reason.trim();
  await runCashRpc(req, res, "reopen_courier_handover", { p_id: id, p_reason: reason },
    { action: "reopen_courier_handover", entityType: "courier_handover", entityId: id, details: { reason } });
});

export default router;
