import { Router, type Request, type Response } from "express";
import { RecordExpenseBody, ReverseExpenseBody } from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { idParam, runCashRpc } from "./cash-shared";

// S8 money page (docs/archive/tasks/s8-money-page.md): the owner's profit summary, the period's lists and expenses. The
// database functions check the role and the rules (ST170–ST179); a seller may only record today's cash expense.
const router = Router();

export const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar day written YYYY-MM-DD, or null. */
export function dayOf(value: unknown): string | null {
  if (typeof value !== "string" || !DAY.test(value)) return null;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value ? value : null;
}

function periodOf(req: Request, res: Response): { p_from: string; p_to: string } | null {
  const from = dayOf(req.query.from);
  const to = dayOf(req.query.to);
  if (!from || !to) {
    res.status(400).json({ error: "invalid_period" });
    return null;
  }
  return { p_from: from, p_to: to };
}

router.get("/admin/money/summary", requireTeam, guard("GET /admin/money/summary"), async (req: Request, res: Response): Promise<void> => {
  const period = periodOf(req, res);
  if (!period) return;
  await runCashRpc(req, res, "money_summary", period, null);
});

router.get("/admin/money/activity", requireTeam, guard("GET /admin/money/activity"), async (req: Request, res: Response): Promise<void> => {
  const period = periodOf(req, res);
  if (!period) return;
  await runCashRpc(req, res, "money_activity", period, null);
});

router.post("/admin/expenses", requireTeam, guard("POST /admin/expenses"), async (req: Request, res: Response): Promise<void> => {
  const parsed = RecordExpenseBody.safeParse(req.body);
  const spentOn = parsed.success ? dayOf(parsed.data.spent_on) : null;
  if (!parsed.success || !spentOn || parsed.data.note.trim() === "") {
    res.status(400).json({ error: "invalid_expense" });
    return;
  }
  const { category, amount, paid_from, note, person_id, client_key } = parsed.data;
  await runCashRpc(req, res, "record_expense", {
    p_category: category, p_amount: amount, p_paid_from: paid_from, p_spent_on: spentOn, p_note: note.trim(),
    p_person_id: person_id ?? null, p_client_key: client_key ?? null,
  }, { action: "record_expense", entityType: "expense", details: { category, amount, paid_from, spent_on: spentOn } }, 201);
});

router.post("/admin/expenses/:id/reverse", requireTeam, guard("POST /admin/expenses/:id/reverse"), async (req: Request, res: Response): Promise<void> => {
  const id = idParam(req, res);
  if (!id) return;
  const parsed = ReverseExpenseBody.safeParse(req.body);
  if (!parsed.success || parsed.data.reason.trim() === "") {
    res.status(400).json({ error: "reason_required" });
    return;
  }
  await runCashRpc(req, res, "reverse_expense", { p_id: id, p_reason: parsed.data.reason.trim() },
    { action: "reverse_expense", entityType: "expense", entityId: id, details: { reason: parsed.data.reason.trim() } }, 201);
});

export default router;
