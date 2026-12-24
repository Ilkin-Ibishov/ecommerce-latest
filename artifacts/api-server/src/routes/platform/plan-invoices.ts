/**
 * Platform owner's side of manual plan billing (design note s15-plans-and-trial §5, bible §7):
 *   GET  /platform/plan-invoices?status=claimed  invoices to check against the bank account
 *   POST /platform/plan-invoices/:id/confirm      the transfer arrived: the paid period starts
 *   POST /platform/plan-invoices/:id/reject       no transfer found: the claim ends
 * Guard: a super admin session, or the platform service token (X-Platform-Service-Token) so the
 * owner can confirm from a script while the control-plane login is not set up.
 */
import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { requireSuperAdmin } from "../../middlewares/requireSuperAdmin";
import { requireServiceCredential } from "../../middlewares/requireServiceCredential";
import { writePlatformAudit } from "../../lib/platform/audit";
import { captureServerEvent } from "../../lib/posthog";
import { sendInternalError } from "../../lib/db-error";
import { param } from "../../lib/param";
import { logger } from "../../lib/logger";
import { confirmInvoice, listInvoices, rejectInvoice } from "../../lib/platform/plan-invoices";

const router: IRouter = Router();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES = new Set(["open", "claimed", "paid", "void", "rejected"]);

/** Service token when the header is sent, otherwise a super admin session. */
function superAdminOrService(req: Request, res: Response, next: NextFunction): void {
  if (req.get("x-platform-service-token")) {
    void requireServiceCredential(req, res, next);
    return;
  }
  void requireSuperAdmin(req, res, next);
}

/** The audit log lives in the control plane; a failure there never undoes a decision already saved. */
function audit(input: Parameters<typeof writePlatformAudit>[0]): void {
  try {
    writePlatformAudit(input);
  } catch (err) {
    logger.warn({ err }, "platform plan invoices: audit write failed");
  }
}

const actorOf = (req: Request): string => (req.superAdmin ? `super_admin:${req.superAdmin.userId}` : "service");

router.get("/platform/plan-invoices", superAdminOrService, async (req, res): Promise<void> => {
  const raw = typeof req.query.status === "string" ? req.query.status : "claimed";
  if (!STATUSES.has(raw)) {
    res.status(400).json({ error: "invalid_status" });
    return;
  }
  try {
    res.json({ data: await listInvoices(raw) });
  } catch (err) {
    sendInternalError(req, res, { err }, "platform plan invoices: list failed");
  }
});

router.post("/platform/plan-invoices/:id/confirm", superAdminOrService, async (req, res): Promise<void> => {
  const id = param(req, "id");
  if (!id || !UUID.test(id)) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  try {
    const invoice = await confirmInvoice(id, actorOf(req), new Date());
    audit({
      actorId: req.superAdmin?.userId,
      action: "confirm_plan_invoice",
      entity: "store_plan_invoice",
      entityId: id,
      storeId: invoice?.store_id,
      changes: { plan: invoice?.plan, period_start: invoice?.period_start, period_end: invoice?.period_end },
    });
    captureServerEvent({
      distinctId: req.superAdmin?.userId ?? "platform",
      event: "plan_invoice_paid",
      storeId: invoice?.store_id,
      properties: { invoice_id: id, plan_id: invoice?.plan },
    });
    res.json({ data: invoice });
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "ST150") {
      res.status(404).json({ error: "not_found" });
      return;
    }
    if (code === "ST151") {
      res.status(409).json({ error: "invoice_not_pending" });
      return;
    }
    sendInternalError(req, res, { err }, "platform plan invoices: confirm failed");
  }
});

router.post("/platform/plan-invoices/:id/reject", superAdminOrService, async (req, res): Promise<void> => {
  const id = param(req, "id");
  if (!id || !UUID.test(id)) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  try {
    const invoice = await rejectInvoice(id, actorOf(req), new Date());
    if (!invoice) {
      res.status(409).json({ error: "invoice_not_pending" });
      return;
    }
    audit({
      actorId: req.superAdmin?.userId,
      action: "reject_plan_invoice",
      entity: "store_plan_invoice",
      entityId: id,
      storeId: invoice.store_id,
    });
    res.json({ data: invoice });
  } catch (err) {
    sendInternalError(req, res, { err }, "platform plan invoices: reject failed");
  }
});

export default router;
