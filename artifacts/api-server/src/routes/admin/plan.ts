/**
 * Owner plan routes (design note s15-plans-and-trial §5, bible §7):
 *   GET  /api/admin/plan                    the plans, the store's plan state, usage and the open invoice
 *   POST /api/admin/plan/choose             { plan, interval } makes a bank-transfer invoice
 *   POST /api/admin/plan/invoices/:id/paid  the owner says the transfer was sent ("I paid")
 * No money moves here. The platform owner confirms the transfer by hand.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { ChooseStorePlanBody } from "@workspace/api-zod";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { storeIdOf } from "../../lib/store-scope";
import { param } from "../../lib/param";
import { config } from "../../lib/config";
import { sendInternalError } from "../../lib/db-error";
import { writeAudit } from "../../lib/audit";
import { PLAN_IDS, PLANS, planPrice, YEAR_MONTHS_CHARGED } from "../../lib/platform/plan-catalog";
import { CLAIM_GRACE_DAYS } from "../../lib/platform/plan-state";
import { countPlanUsage, loadPlanState } from "../../lib/platform/plan-io";
import { claimInvoice, createInvoice, voidOpenInvoice } from "../../lib/platform/plan-invoices";

const router: IRouter = Router();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const catalog = () =>
  PLAN_IDS.map((id) => ({
    id,
    monthly: PLANS[id].monthly,
    yearly: planPrice(id, "yearly"),
    points: PLANS[id].points,
    limits: PLANS[id].limits,
    own_domain: PLANS[id].ownDomain,
  }));

router.get("/admin/plan", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  const storeId = storeIdOf(req);
  try {
    const [state, products, staff] = await Promise.all([
      loadPlanState(storeId),
      countPlanUsage(storeId, "products"),
      countPlanUsage(storeId, "staff_seats"),
    ]);
    res.json({
      data: {
        plans: catalog(),
        year_months_charged: YEAR_MONTHS_CHARGED,
        claim_grace_days: CLAIM_GRACE_DAYS,
        bank_details: config.planBankDetails || null,
        usage: { products, staff_seats: staff },
        ...state,
      },
    });
  } catch (err) {
    sendInternalError(req, res, { err }, "admin plan: failed to read plan state");
  }
});

router.post("/admin/plan/choose", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  const parsed = ChooseStorePlanBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_plan" });
    return;
  }
  const { plan, interval } = parsed.data;
  const storeId = storeIdOf(req);
  try {
    const state = await loadPlanState(storeId);
    if (state.pending_invoice?.status === "claimed") {
      res.status(409).json({ error: "claim_pending", invoice_id: state.pending_invoice.id });
      return;
    }
    // A smaller plan is refused while the store is over its limits (bible §7: hide first).
    const limits = PLANS[plan].limits;
    const [products, staff] = await Promise.all([
      countPlanUsage(storeId, "products"),
      countPlanUsage(storeId, "staff_seats"),
    ]);
    if (limits.products !== null && products > limits.products) {
      res.status(409).json({ error: "over_new_limit", resource: "products", limit: limits.products, usage: products });
      return;
    }
    if (staff > limits.staff) {
      res.status(409).json({ error: "over_new_limit", resource: "staff_seats", limit: limits.staff, usage: staff });
      return;
    }
    await voidOpenInvoice(storeId);
    const invoice = await createInvoice(storeId, plan, interval);
    // #653: the plan the owner chose, next to the plan in force now.
    writeAudit({
      admin: req.admin!, req, actorId: req.user!.id, action: "choose_plan", entityType: "plan", entityId: null,
      details: { changes: { plan: [state.plan ?? null, plan] }, interval },
    });
    res.status(201).json({ data: { invoice, bank_details: config.planBankDetails || null } });
  } catch (err) {
    // Two chooses at once: the one-pending-invoice index refuses the second.
    if ((err as { code?: string }).code === "23505") {
      res.status(409).json({ error: "invoice_pending" });
      return;
    }
    sendInternalError(req, res, { err }, "admin plan: failed to create invoice");
  }
});

router.post("/admin/plan/invoices/:id/paid", requireAdmin, async (req: Request, res: Response): Promise<void> => {
  const id = param(req, "id");
  if (!id || !UUID.test(id)) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  try {
    const invoice = await claimInvoice(storeIdOf(req), id, new Date());
    if (!invoice) {
      res.status(409).json({ error: "invoice_not_open" });
      return;
    }
    res.json({ data: { invoice } });
  } catch (err) {
    sendInternalError(req, res, { err }, "admin plan: failed to mark invoice paid");
  }
});

export default router;
