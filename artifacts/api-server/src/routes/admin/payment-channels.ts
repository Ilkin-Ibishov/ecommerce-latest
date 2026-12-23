import { Router, type Request, type Response } from "express";
import {
  AddPaymentChannelRateBody,
  CreatePaymentChannelsBody,
  SetInstallmentDefaultBody,
  UpdatePaymentChannelBody,
} from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { callAdminRpc, sendDbError } from "../../lib/db-error";
import { idParam, runCashRpc } from "./cash-shared";

// #407 PR 3 (docs/design-notes/bank-commission-407.md §6): POS terminals, installment plans (U1 multi-term),
// append-only rate history, and store default installment limit. The database enforces OWNER vs staff-safe read.
const router = Router();

router.get(
  "/admin/payment-channels",
  requireTeam,
  guard("GET /admin/payment-channels"),
  async (req: Request, res: Response): Promise<void> => {
    await runCashRpc(req, res, "list_payment_channels", {}, null);
  },
);

router.post(
  "/admin/payment-channels",
  requireTeam,
  guard("POST /admin/payment-channels"),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = CreatePaymentChannelsBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_payment_channel" });
      return;
    }
    const body = parsed.data;
    const label = body.label.trim();
    const bankName = body.bank_name.trim();
    if (!label || !bankName) {
      res.status(400).json({ error: "invalid_payment_channel" });
      return;
    }
    if (body.kind === "installment") {
      if (!body.pos_channel_id || !body.plans || body.plans.length === 0) {
        res.status(400).json({ error: "invalid_payment_channel" });
        return;
      }
    } else if (body.pos_channel_id !== undefined || body.plans !== undefined) {
      res.status(400).json({ error: "invalid_payment_channel" });
      return;
    }
    const payload = { ...body, label, bank_name: bankName };
    const { data, error } = await callAdminRpc(req.admin!, "create_payment_channels", {
      p_payload: payload,
      p_session_user: req.user!.id,
    });
    if (error) {
      sendDbError(req, res, error);
      return;
    }
    const created = Array.isArray((data as { channels?: unknown } | null)?.channels)
      ? ((data as { channels: Array<{ id?: string }> }).channels)
      : [];
    const ids = created.map((c) => c.id).filter((x): x is string => typeof x === "string");
    writeAudit({
      admin: req.admin!,
      req,
      actorId: req.user!.id,
      action: "create_payment_channel",
      entityType: "payment_channel",
      entityId: ids[0],
      details: {
        kind: body.kind,
        label,
        bank_name: bankName,
        count: ids.length,
        channel_ids: ids,
        ...(body.kind === "installment" && body.pos_channel_id ? { pos_channel_id: body.pos_channel_id } : {}),
      },
    });
    res.status(201).json(data ?? {});
  },
);

router.put(
  "/admin/payment-channels/settings",
  requireTeam,
  guard("PUT /admin/payment-channels/settings"),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = SetInstallmentDefaultBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_payment_channel" });
      return;
    }
    await runCashRpc(
      req,
      res,
      "set_installment_default",
      { p_months: parsed.data.installment_default_months },
      {
        action: "set_installment_default",
        entityType: "bank_settings",
        details: { installment_default_months: parsed.data.installment_default_months },
      },
    );
  },
);

router.patch(
  "/admin/payment-channels/:id",
  requireTeam,
  guard("PATCH /admin/payment-channels/:id"),
  async (req: Request, res: Response): Promise<void> => {
    const id = idParam(req, res);
    if (!id) return;
    const parsed = UpdatePaymentChannelBody.safeParse(req.body);
    if (!parsed.success || Object.keys(parsed.data).length === 0) {
      res.status(400).json({ error: "invalid_payment_channel" });
      return;
    }
    const patch = { ...parsed.data };
    if (patch.label !== undefined) {
      patch.label = patch.label.trim();
      if (!patch.label) {
        res.status(400).json({ error: "invalid_payment_channel" });
        return;
      }
    }
    if (patch.bank_name !== undefined) {
      patch.bank_name = patch.bank_name.trim();
      if (!patch.bank_name) {
        res.status(400).json({ error: "invalid_payment_channel" });
        return;
      }
    }
    const { data, error } = await callAdminRpc(req.admin!, "update_payment_channel", {
      p_channel_id: id,
      p_patch: patch,
      p_session_user: req.user!.id,
    });
    if (error) {
      sendDbError(req, res, error);
      return;
    }
    const cascaded = (data as { deactivated_plans_count?: unknown } | null)?.deactivated_plans_count;
    writeAudit({
      admin: req.admin!,
      req,
      actorId: req.user!.id,
      action: "update_payment_channel",
      entityType: "payment_channel",
      entityId: id,
      details: typeof cascaded === "number" && cascaded > 0 ? { ...patch, deactivated_plans_count: cascaded } : patch,
    });
    res.status(200).json(data ?? {});
  },
);

router.get(
  "/admin/payment-channels/:id/rates",
  requireTeam,
  guard("GET /admin/payment-channels/:id/rates"),
  async (req: Request, res: Response): Promise<void> => {
    const id = idParam(req, res);
    if (!id) return;
    await runCashRpc(req, res, "payment_channel_rate_history", { p_channel_id: id }, null);
  },
);

router.post(
  "/admin/payment-channels/:id/rates",
  requireTeam,
  guard("POST /admin/payment-channels/:id/rates"),
  async (req: Request, res: Response): Promise<void> => {
    const id = idParam(req, res);
    if (!id) return;
    const parsed = AddPaymentChannelRateBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_commission_rate" });
      return;
    }
    const fixedFee = parsed.data.fixed_fee ?? 0;
    await runCashRpc(
      req,
      res,
      "add_payment_channel_rate",
      { p_channel_id: id, p_pct: parsed.data.pct, p_fixed_fee: fixedFee },
      {
        action: "add_payment_channel_rate",
        entityType: "payment_channel",
        entityId: id,
        details: { pct: parsed.data.pct, fixed_fee: fixedFee },
      },
      201,
    );
  },
);

export default router;
