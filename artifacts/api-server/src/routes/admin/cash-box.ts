import { Router, type Request, type Response } from "express";
import { StartCashBoxBody, RecordCashCountBody, CloseCashBoxBody, ApproveCashCloseBody } from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { sendDbError } from "../../lib/db-error";
import { hideWithout, idParam, limitOf, runCashRpc } from "./cash-shared";

// S7 cash box: start, blind count, close and the owner's approval (docs/archive/design-notes/s7-till-close.md §1, §4).
// The functions decide who may do what: a seller sees no expected cash before counting (rules §6).
const router = Router();

router.get("/admin/cash/box", requireTeam, guard("GET /admin/cash/box"), async (req: Request, res: Response): Promise<void> => {
  await runCashRpc(req, res, "cash_box_state", {}, null);
});

// Who can give or take cash: the store's owners and sellers (a close's "who took the rest", a movement's person).
router.get("/admin/cash/people", requireTeam, guard("GET /admin/cash/people"), async (req: Request, res: Response): Promise<void> => {
  const { data, error } = await req.admin!.from("users").select("id, full_name, role")
    .in("role", ["admin", "staff"]).order("full_name", { ascending: true }).limit(200);
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  res.json({ items: data ?? [] });
});

router.post("/admin/cash/start", requireTeam, guard("POST /admin/cash/start"), async (req: Request, res: Response): Promise<void> => {
  const parsed = StartCashBoxBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_cash_count" });
    return;
  }
  await runCashRpc(req, res, "start_cash_box", { p_counts: parsed.data.counts },
    { action: "start_cash_box", entityType: "cash_close" }, 201);
});

router.post("/admin/cash/counts", requireTeam, guard("POST /admin/cash/counts"), async (req: Request, res: Response): Promise<void> => {
  const parsed = RecordCashCountBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_cash_count" });
    return;
  }
  await runCashRpc(req, res, "record_cash_count", { p_counts: parsed.data.counts },
    { action: "record_cash_count", entityType: "cash_count" }, 201);
});

router.post("/admin/cash/closes", requireTeam, guard("POST /admin/cash/closes"), async (req: Request, res: Response): Promise<void> => {
  const parsed = CloseCashBoxBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_cash_close" });
    return;
  }
  const { period_close_id, kept_amount, taken_by, reason } = parsed.data;
  await runCashRpc(req, res, "close_cash_box", {
    p_period_close_id: period_close_id, p_kept_amount: kept_amount, p_taken_by: taken_by ?? null,
    p_reason: reason?.trim() ? reason.trim() : null,
  }, { action: "close_cash_box", entityType: "cash_close", details: { kept_amount, taken_by: taken_by ?? null } }, 201,
  // Without money.view the close answer leaves out the store's running totals and the period's breakdown (blind count).
  hideWithout(req, "money.view", ["totals", "period"]));
});

router.get("/admin/cash/closes", requireTeam, guard("GET /admin/cash/closes"), async (req: Request, res: Response): Promise<void> => {
  const { data, error } = await req.admin!.from("cash_closes")
    .select("id, kind, closed_at, opening_amount, expected_amount, counted_amount, difference, kept_amount, taken_out_amount, reason, needs_owner, approved_at, approval_note, totals, first_difference, closed_by_user:users!cash_closes_closed_by_fkey ( full_name ), taken_by_user:users!cash_closes_taken_by_fkey ( full_name ), approved_by_user:users!cash_closes_approved_by_fkey ( full_name )")
    .order("closed_at", { ascending: false }).order("id", { ascending: false }).limit(limitOf(req));
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  res.json({ items: data ?? [] });
});

router.post("/admin/cash/closes/:id/approve", requireTeam, guard("POST /admin/cash/closes/:id/approve"), async (req: Request, res: Response): Promise<void> => {
  const id = idParam(req, res);
  if (!id) return;
  const parsed = ApproveCashCloseBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_approval" });
    return;
  }
  const note = parsed.data.note?.trim() ? parsed.data.note.trim() : null;
  await runCashRpc(req, res, "approve_cash_close", { p_close_id: id, p_note: note },
    { action: "approve_cash_close", entityType: "cash_close", entityId: id, details: { note } });
});

export default router;
