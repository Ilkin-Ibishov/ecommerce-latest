import type { Request, Response, Router } from "express";
import { ExchangeCustomerReturnBody, RejectCustomerReturnBody } from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";
import { param, UUID_RE } from "../../lib/param";

// S11 returns, settling a waiting one: an exchange with no money out (#349), or the owner's approval or rejection.

async function decide(req: Request, res: Response, reject: boolean): Promise<void> {
  const id = param(req, "id");
  let reason: string | undefined;
  if (reject) {
    const parsed = RejectCustomerReturnBody.safeParse(req.body);
    reason = parsed.success ? parsed.data.reason.trim() : "";
    if (!reason) {
      res.status(400).json({ error: "reject_reason_required" });
      return;
    }
  }
  if (!UUID_RE.test(id)) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  const db = req.admin!;
  const { data, error } = reject
    ? await db.rpc("reject_customer_return", { p_id: id, p_reason: reason!, p_actor: req.user!.id })
    : await db.rpc("approve_customer_return", { p_id: id, p_actor: req.user!.id });
  if (error) {
    sendDbError(req, res, error, { logMessage: `Failed to ${reject ? "reject" : "approve"} a return` });
    return;
  }
  writeAudit({
    admin: db,
    req,
    actorId: req.user!.id,
    action: reject ? "reject_customer_return" : "approve_customer_return",
    entityType: "customer_return",
    entityId: id,
    details: reject ? { reason } : {},
  });
  res.json(data);
}

/** Registers the exchange, approve and reject routes. */
export function registerReturnDecisionRoutes(router: Router): void {
  // #349 (rules §5): an exchange where no money goes out needs no approval. The database checks the new sale.
  router.post("/admin/returns/:id/exchange", requireTeam, guard("POST /admin/returns/:id/exchange"), async (req: Request, res: Response): Promise<void> => {
    const id = param(req, "id");
    const parsed = ExchangeCustomerReturnBody.safeParse(req.body);
    if (!parsed.success || !Number.isInteger(parsed.data.sale_number)) {
      res.status(400).json({ error: "invalid_input" });
      return;
    }
    if (!UUID_RE.test(id)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const db = req.admin!;
    const { data, error } = await db.rpc("post_return_by_exchange", {
      p_return: id,
      p_sale_number: parsed.data.sale_number,
      p_actor: req.user!.id,
    });
    if (error) {
      sendDbError(req, res, error, { logMessage: "Failed to settle a return as an exchange" });
      return;
    }
    writeAudit({
      admin: db,
      req,
      actorId: req.user!.id,
      action: "exchange_customer_return",
      entityType: "customer_return",
      entityId: id,
      details: { sale_number: parsed.data.sale_number },
    });
    res.json(data);
  });

  router.post("/admin/returns/:id/approve", requireTeam, guard("POST /admin/returns/:id/approve"), (req, res) => decide(req, res, false));
  router.post("/admin/returns/:id/reject", requireTeam, guard("POST /admin/returns/:id/reject"), (req, res) => decide(req, res, true));
}
