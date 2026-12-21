import { Router, type Request, type Response } from "express";
import {
  CreateCounterCustomerBody, SetCounterCustomerLimitBody, RecordCounterRepaymentBody, RecordCounterWriteOffBody,
  ReverseCounterDebtEntryBody,
} from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";
import { normalisePhone, phoneDigits } from "../../lib/till-phone";

// S6 till customers, their debt and the till's limits (docs/archive/design-notes/s6-till-payments.md §4, rules §5–§6).
// Debt figures come from counter_customer_debts, computed when a page opens; balances change only through
// post_counter_sale, void_counter_sale, record_counter_debt_entry and reverse_counter_debt_entry, which take the
// store's debt lock.
const router = Router();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function debtsOf(req: Request, customerId: string | null) {
  return req.admin!.rpc("counter_customer_debts", { p_store_id: req.admin!.storeId, p_customer_id: customerId ?? undefined });
}

router.get("/admin/counter/customers", requireTeam, guard("GET /admin/counter/customers"), async (req: Request, res: Response): Promise<void> => {
  const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";
  const { data, error } = await debtsOf(req, null);
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  const qDigits = phoneDigits(q);
  const items = (data ?? [])
    .filter((c) => !q || c.name.toLowerCase().includes(q) || (qDigits.length >= 3 && phoneDigits(c.phone).includes(qDigits)))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 50);
  res.json({ items });
});

router.post("/admin/counter/customers", requireTeam, guard("POST /admin/counter/customers"), async (req: Request, res: Response): Promise<void> => {
  const parsed = CreateCounterCustomerBody.safeParse(req.body);
  const phone = parsed.success ? normalisePhone(parsed.data.phone) : "";
  if (!parsed.success || !/^\+?[0-9]{7,15}$/.test(phone) || parsed.data.name.trim() === "") {
    res.status(400).json({ error: "invalid_customer", details: "a name and a phone of 7 to 15 digits are needed" });
    return;
  }
  const { data, error } = await req.admin!.from("counter_customers")
    .insert({ name: parsed.data.name.trim(), phone, created_by: req.user!.id }).select("id").single();
  if (error) {
    if (error.code === "23505") {
      res.status(409).json({ error: "customer_phone_taken" });
      return;
    }
    sendDbError(req, res, error);
    return;
  }
  writeAudit({ admin: req.admin!, req, actorId: req.user!.id, action: "create_counter_customer", entityType: "counter_customer", entityId: data.id, details: {} });
  const debts = await debtsOf(req, data.id);
  res.status(201).json(debts.data?.[0] ?? { customer_id: data.id });
});

router.get("/admin/counter/customers/:id", requireTeam, guard("GET /admin/counter/customers/:id"), async (req: Request, res: Response): Promise<void> => {
  const id = String(req.params.id);
  if (!UUID.test(id)) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  const [debts, sales, entries] = await Promise.all([
    debtsOf(req, id),
    req.admin!.from("counter_sales")
      .select("id, sale_number, posting_date, resolved_at, status, total_amount, counter_sale_payments ( method, amount )")
      .eq("customer_id", id).order("posting_date", { ascending: false }).limit(200),
    req.admin!.from("counter_debt_entries")
      .select("id, kind, amount, method, reason, reverses_entry_id, created_at, actor:users!counter_debt_entries_actor_id_fkey ( full_name )")
      .eq("customer_id", id).order("created_at", { ascending: false }).limit(200),
  ]);
  const err = debts.error ?? sales.error ?? entries.error;
  if (err) {
    sendDbError(req, res, err);
    return;
  }
  const customer = debts.data?.[0];
  if (!customer) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  res.json({ ...customer, sales: sales.data ?? [], entries: entries.data ?? [] });
});

router.patch("/admin/counter/customers/:id/limit", requireTeam, guard("PATCH /admin/counter/customers/:id/limit"), async (req: Request, res: Response): Promise<void> => {
  const parsed = SetCounterCustomerLimitBody.safeParse(req.body);
  const id = String(req.params.id);
  if (!parsed.success || !UUID.test(id)) {
    res.status(400).json({ error: "invalid_limit" });
    return;
  }
  const limit = parsed.data.debt_limit === null ? null : Math.round(parsed.data.debt_limit * 100) / 100;
  const old = await req.admin!.from("counter_customers").select("debt_limit").eq("id", id).maybeSingle();
  if (old.error) {
    sendDbError(req, res, old.error);
    return;
  }
  if (!old.data) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  const { error } = await req.admin!.from("counter_customers")
    .update({ debt_limit: limit, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  // Rules §5: a limit change is logged with the old and the new value, who and when.
  writeAudit({ admin: req.admin!, req, actorId: req.user!.id, action: "set_counter_customer_limit", entityType: "counter_customer", entityId: id, details: { old: old.data.debt_limit, new: limit } });
  const debts = await debtsOf(req, id);
  res.json(debts.data?.[0] ?? {});
});

async function debtEntry(req: Request, res: Response, kind: "repayment" | "write_off", amount: number, method: string | null, reason: string | null, clientKey?: string) {
  const id = String(req.params.id);
  if (!UUID.test(id)) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  const { data, error } = await req.admin!.rpc("record_counter_debt_entry", {
    p_customer_id: id, p_kind: kind, p_amount: amount, p_method: method ?? "", p_reason: reason ?? "",
    p_session_user: req.user!.id,
    // S7 (issue #336): a resent repayment with the same key returns the first entry instead of a second one.
    p_client_key: clientKey,
  });
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  writeAudit({ admin: req.admin!, req, actorId: req.user!.id, action: `counter_debt_${kind}`, entityType: "counter_customer", entityId: id, details: { amount, method, reason } });
  res.status(201).json(data);
}

router.post("/admin/counter/customers/:id/repayments", requireTeam, guard("POST /admin/counter/customers/:id/repayments"), async (req: Request, res: Response): Promise<void> => {
  const parsed = RecordCounterRepaymentBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_debt_amount" });
    return;
  }
  await debtEntry(req, res, "repayment", parsed.data.amount, parsed.data.method, null, parsed.data.client_key);
});

router.post("/admin/counter/customers/:id/write-offs", requireTeam, guard("POST /admin/counter/customers/:id/write-offs"), async (req: Request, res: Response): Promise<void> => {
  const parsed = RecordCounterWriteOffBody.safeParse(req.body);
  if (!parsed.success || parsed.data.reason.trim() === "") {
    res.status(400).json({ error: "write_off_reason_required" });
    return;
  }
  await debtEntry(req, res, "write_off", parsed.data.amount, null, parsed.data.reason.trim());
});

// Audit M1: the owner undoes a repayment or write-off typed by mistake; a new reversal row puts the amount back.
router.post("/admin/counter/debt-entries/:id/reverse", requireTeam, guard("POST /admin/counter/debt-entries/:id/reverse"), async (req: Request, res: Response): Promise<void> => {
  const parsed = ReverseCounterDebtEntryBody.safeParse(req.body);
  const id = String(req.params.id);
  if (!parsed.success || parsed.data.reason.trim() === "") {
    res.status(400).json({ error: "reversal_reason_required" });
    return;
  }
  if (!UUID.test(id)) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  const { data, error } = await req.admin!.rpc("reverse_counter_debt_entry", {
    p_entry_id: id, p_reason: parsed.data.reason.trim(), p_session_user: req.user!.id,
  });
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  writeAudit({ admin: req.admin!, req, actorId: req.user!.id, action: "counter_debt_reversal", entityType: "counter_debt_entry", entityId: id, details: { reason: parsed.data.reason.trim() } });
  res.status(201).json(data);
});

router.get("/admin/counter/debts", requireTeam, guard("GET /admin/counter/debts"), async (req: Request, res: Response): Promise<void> => {
  const [debts, settings] = await Promise.all([
    debtsOf(req, null),
    req.admin!.rpc("counter_settings_effective", { p_store_id: req.admin!.storeId }),
  ]);
  const err = debts.error ?? settings.error;
  if (err) {
    sendDbError(req, res, err);
    return;
  }
  // Rules §6: the debts page lists who owes, oldest debt first.
  const items = (debts.data ?? []).filter((c) => c.balance > 0)
    .sort((a, b) => String(a.owed_since).localeCompare(String(b.owed_since)));
  const open = items.reduce((s, c) => s + Math.round(c.balance * 100), 0) / 100;
  const st = settings.data;
  res.json({ items, open_debt: open, cap_enabled: st?.debt_cap_enabled ?? true, cap_amount: st?.debt_cap_amount ?? 1000 });
});

export default router;
