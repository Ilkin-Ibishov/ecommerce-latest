import type { Request, Response } from "express";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { updateReservationPrice } from "../../lib/rpc";
import { sendDbError } from "../../lib/db-error";
import { ReleaseReservationBody, UpdateReservationPriceBody } from "@workspace/api-zod";
import { router, normalizeId, mapReservationRow, type RawReservationRow } from "./reservations-shared";

// ─── 6. Release Reservation (Owner Only) ─────────────────────────────────────
router.post(
  "/admin/reservations/:id/release",
  requireTeam,
  guard("POST /admin/reservations/:id/release"),
  async (req: Request, res: Response): Promise<void> => {
    const parseResult = ReleaseReservationBody.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: "Validation failed", details: parseResult.error.format() });
      return;
    }

    const release_reason = parseResult.data.release_reason.trim();
    if (!release_reason) {
      res.status(400).json({ error: "Release reason is required" });
      return;
    }
    const admin = req.admin!;
    const user = req.user!;
    const id = normalizeId(req.params.id);

    const { data: updated, error: updateErr } = await admin
      .from("reservations")
      .update({
        status: "released",
        released_by: user.id,
        released_at: new Date().toISOString(),
        release_reason,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("status", "active")
      .select()
      .maybeSingle();

    if (updateErr) {
      sendDbError(req, res, updateErr);
      return;
    }

    if (!updated) {
      const { data: existing, error: existingErr } = await admin
        .from("reservations")
        .select("id, status")
        .eq("id", id)
        .maybeSingle();
      if (existingErr) {
        sendDbError(req, res, existingErr);
        return;
      }
      if (!existing) {
        res.status(404).json({ error: "Reservation not found" });
        return;
      }
      res.status(409).json({ error: `Cannot release reservation in ${existing.status} status` });
      return;
    }

    writeAudit({
      admin,
      req,
      actorId: user.id,
      action: "release_reservation",
      entityType: "reservation",
      entityId: id,
      details: { release_reason },
    });

    res.json(mapReservationRow(updated as unknown as RawReservationRow));
    return;
  },
);

// ─── 7. Update Agreed Price (Owner Only) ─────────────────────────────────────
router.patch(
  "/admin/reservations/:id/price",
  requireTeam,
  guard("PATCH /admin/reservations/:id/price"),
  async (req: Request, res: Response): Promise<void> => {
    const parseResult = UpdateReservationPriceBody.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: "Validation failed", details: parseResult.error.format() });
      return;
    }

    const { agreed_price } = parseResult.data;
    const admin = req.admin!;
    const user = req.user!;
    const id = normalizeId(req.params.id);

    const { data: updated, error: rpcErr } = await updateReservationPrice(admin, id, agreed_price, user.id);
    if (rpcErr || !updated) {
      sendDbError(req, res, rpcErr ?? new Error("Failed to update reservation price"));
      return;
    }

    writeAudit({
      admin,
      req,
      actorId: user.id,
      action: "update_reservation_price",
      entityType: "reservation",
      entityId: id,
      details: { agreed_price },
    });

    res.json(mapReservationRow(updated));
    return;
  },
);
