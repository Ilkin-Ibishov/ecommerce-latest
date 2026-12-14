import type { Request, Response } from "express";
import { requireStaffOrAdmin, ownerOnly } from "../../middlewares/requireStaffOrAdmin";
import { writeAudit } from "../../lib/audit";
import { createReservation } from "../../lib/rpc";
import { sendDbError } from "../../lib/db-error";
import { parsePaginationQuery, quotePostgrestValue } from "../../lib/pagination";
import { CreateReservationBody } from "@workspace/api-zod";
import { router, mapReservationRow, type RawReservationRow } from "./reservations-shared";

// ─── 2. Aged Reservations List (Owner Only) ─────────────────────────────────
router.get(
  "/admin/reservations/aged",
  requireStaffOrAdmin,
  ownerOnly,
  async (req: Request, res: Response): Promise<void> => {
    const parsed = parsePaginationQuery(req.query);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const { limit, offset } = parsed.data;
    const admin = req.admin!;
    const rawDays = req.query.days ?? req.query.threshold_days;
    let days = 7;
    if (rawDays !== undefined && rawDays !== "") {
      if (Array.isArray(rawDays) || typeof rawDays !== "string" || !/^[1-9]\d*$/.test(rawDays.trim())) {
        res.status(400).json({ error: "days must be a positive integer" });
        return;
      }
      days = Number.parseInt(rawDays.trim(), 10);
      if (!Number.isSafeInteger(days) || days <= 0) {
        res.status(400).json({ error: "days must be a positive integer" });
        return;
      }
    }
    const thresholdDate = new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();

    const { data: reservations, count, error } = await admin
      .from("reservations_view")
      .select(
        `
        *,
        product_variants (
          id,
          sku,
          products (
            id,
            product_translations (
              lang_code,
              title
            )
          )
        )
      `,
        { count: "exact" },
      )
      // S4: an order's holds belong to the order, not to the aged holds list.
      .neq("hold_type", "order_hold")
      .or(`effective_status.eq.expired,and(effective_status.eq.active,created_at.lte.${quotePostgrestValue(thresholdDate)})`)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + limit - 1);

    if (error) {
      sendDbError(req, res, error);
      return;
    }

    const items = ((reservations ?? []) as unknown as RawReservationRow[]).map(mapReservationRow);
    res.json({ items, total: count ?? 0 });
    return;
  },
);

// ─── 3. Create Deposit Reservation (Staff & Admin) ───────────────────────────
router.post("/admin/reservations", requireStaffOrAdmin, async (req: Request, res: Response): Promise<void> => {
  const parseResult = CreateReservationBody.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({ error: "Validation failed", details: parseResult.error.format() });
    return;
  }

  const {
    variant_id,
    quantity,
    customer_name,
    customer_phone,
    hold_type = "deposit",
    agreed_price,
    paid_amount = 0,
    notes,
    expires_at,
    payment_method,
  } = parseResult.data;

  if (paid_amount > agreed_price) {
    res.status(400).json({ error: "Paid amount cannot exceed agreed price" });
    return;
  }

  const admin = req.admin!;
  const user = req.user!;

  const { data: created, error: rpcErr } = await createReservation(admin, {
    variantId: variant_id,
    quantity,
    customerName: customer_name,
    customerPhone: customer_phone,
    agreedPrice: agreed_price,
    paidAmount: paid_amount,
    holdType: hold_type,
    notes: notes ?? null,
    expiresAt: expires_at ? new Date(expires_at).toISOString() : null,
    actorId: user.id,
    paymentMethod: payment_method ?? "cash",
  });

  if (rpcErr || !created) {
    sendDbError(req, res, rpcErr ?? new Error("Failed to create reservation"));
    return;
  }

  writeAudit({
    admin,
    req,
    actorId: user.id,
    action: "create_reservation",
    entityType: "reservation",
    entityId: String(created.id ?? ""),
    details: {
      variant_id,
      quantity,
      agreed_price,
      paid_amount,
      payment_method: payment_method ?? "cash",
      hold_type,
    },
  });

  res.status(201).json(mapReservationRow(created));
  return;
});
