import type { Request, Response } from "express";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { fulfilReservation, recordReservationPayment } from "../../lib/rpc";
import { sendDbError } from "../../lib/db-error";
import { FulfilReservationBody, RecordReservationPaymentBody } from "@workspace/api-zod";
import { router, normalizeId, mapReservationRow, type RawReservationRow } from "./reservations-shared";

// ─── 4. Record Payment Installment (Staff & Admin) ───────────────────────────
router.post(
  "/admin/reservations/:id/payment",
  requireTeam,
  guard("POST /admin/reservations/:id/payment"),
  async (req: Request, res: Response): Promise<void> => {
    const parseResult = RecordReservationPaymentBody.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: "Validation failed", details: parseResult.error.format() });
      return;
    }

    const { amount, payment_method } = parseResult.data;
    if (amount <= 0) {
      res.status(400).json({ error: "Payment amount must be greater than zero" });
      return;
    }

    const admin = req.admin!;
    const user = req.user!;
    const id = normalizeId(req.params.id);

    const { data: updated, error: rpcErr } = await recordReservationPayment(admin, id, amount, user.id, payment_method ?? "cash");
    if (rpcErr || !updated) {
      sendDbError(req, res, rpcErr ?? new Error("Failed to record payment"));
      return;
    }

    writeAudit({
      admin,
      req,
      actorId: user.id,
      action: "record_reservation_payment",
      entityType: "reservation",
      entityId: id,
      details: {
        amount,
        payment_method: payment_method ?? "cash",
        paid_amount: updated.paid_amount,
        agreed_price: updated.agreed_price,
      },
    });

    res.json(mapReservationRow(updated));
    return;
  },
);

// ─── 5. Fulfil Reservation (Staff & Admin) ───────────────────────────────────
router.post(
  "/admin/reservations/:id/fulfil",
  requireTeam,
  guard("POST /admin/reservations/:id/fulfil"),
  async (req: Request, res: Response): Promise<void> => {
    const parseResult = FulfilReservationBody.safeParse(req.body ?? {});
    if (!parseResult.success) {
      res.status(400).json({ error: "Validation failed", details: parseResult.error.format() });
      return;
    }

    const finalPayment = parseResult.data.final_payment;
    if (!Number.isFinite(finalPayment) || finalPayment < 0) {
      res.status(400).json({ error: "final_payment must be a non-negative number" });
      return;
    }

    const admin = req.admin!;
    const user = req.user!;
    const id = normalizeId(req.params.id);

    const paymentMethod = parseResult.data.payment_method;
    const { data, error } = await fulfilReservation(admin, id, user.id, finalPayment, paymentMethod);
    if (error || !data) {
      sendDbError(req, res, error ?? new Error("Fulfilment failed"));
      return;
    }

    writeAudit({
      admin,
      req,
      actorId: user.id,
      action: "fulfil_reservation",
      entityType: "reservation",
      entityId: id,
      details: { final_payment: finalPayment, payment_method: paymentMethod },
    });

    res.json(mapReservationRow(data as RawReservationRow));
    return;
  },
);
