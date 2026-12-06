import { Router, type Request, type Response } from "express";
import { requireStaffOrAdmin, ownerOnly } from "../../middlewares/requireStaffOrAdmin";
import { writeAudit } from "../../lib/audit";
import {
  createReservation,
  fulfilReservation,
  recordReservationPayment,
  updateReservationPrice,
} from "../../lib/rpc";
import { sendDbError } from "../../lib/db-error";
import { escapeIlike, parsePaginationQuery, quotePostgrestValue } from "../../lib/pagination";
import {
  CreateReservationBody,
  FulfilReservationBody,
  RecordReservationPaymentBody,
  ReleaseReservationBody,
  UpdateReservationPriceBody,
} from "@workspace/api-zod";

const router = Router();

interface RawReservationRow {
  reservation_number?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  created_at?: string | null;
  status?: string;
  effective_status?: string;
  expires_at?: string | null;
  product_title?: string | null;
  variant_sku?: string | null;
  product_variants?: {
    sku?: string | null;
    products?: {
      product_translations?: Array<{ lang_code?: string; title?: string }>;
    } | null;
  } | null;
  [key: string]: unknown;
}

function normalizeId(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? (raw[0] ?? "") : (raw ?? "");
}

function mapReservationRow(r: RawReservationRow) {
  const effective_status =
    r.status === "active" && r.expires_at && new Date(r.expires_at) < new Date()
      ? "expired"
      : (r.effective_status ?? r.status);

  const translations = r.product_variants?.products?.product_translations ?? [];
  const translatedTitle =
    translations.find((t) => t.lang_code === "az")?.title ?? translations[0]?.title ?? null;

  return {
    ...r,
    effective_status,
    product_title: translatedTitle ?? r.product_title ?? null,
    variant_sku: r.product_variants?.sku ?? r.variant_sku ?? null,
    product_variants: undefined,
  };
}

// ─── 1. List Reservations (Staff & Admin) ───────────────────────────────────
router.get("/admin/reservations", requireStaffOrAdmin, async (req: Request, res: Response): Promise<void> => {
  const parsed = parsePaginationQuery(req.query);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const { limit, offset, q } = parsed.data;
  const admin = req.admin!;
  const { status, search, variant_id } = req.query;
  const searchTerm = q || (typeof search === "string" ? search.trim() : "");

  let query = admin
    .from("reservations_view")
    .select(
      `
      *,
      product_variants:variant_id (
        id,
        sku,
        products:product_id (
          id,
          product_translations (
            lang_code,
            title
          )
        )
      )
    `,
      { count: "exact" },
    );

  if (typeof variant_id === "string" && variant_id) {
    query = query.eq("variant_id", variant_id);
  }
  if (typeof status === "string" && status) {
    query = query.eq("effective_status", status);
  }
  if (searchTerm) {
    const term = quotePostgrestValue(`%${escapeIlike(searchTerm)}%`);
    query = query.or(
      `reservation_number.ilike.${term},customer_name.ilike.${term},customer_phone.ilike.${term}`,
    );
  }

  const { data: reservations, count, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) {
    sendDbError(req, res, error);
    return;
  }

  const items = ((reservations ?? []) as unknown as RawReservationRow[]).map(mapReservationRow);
  res.json({ items, total: count ?? 0 });
  return;
});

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
        product_variants:variant_id (
          id,
          sku,
          products:product_id (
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
      hold_type,
    },
  });

  res.status(201).json(mapReservationRow(created));
  return;
});

// ─── 4. Record Payment Installment (Staff & Admin) ───────────────────────────
router.post(
  "/admin/reservations/:id/payment",
  requireStaffOrAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const parseResult = RecordReservationPaymentBody.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: "Validation failed", details: parseResult.error.format() });
      return;
    }

    const { amount } = parseResult.data;
    if (amount <= 0) {
      res.status(400).json({ error: "Payment amount must be greater than zero" });
      return;
    }

    const admin = req.admin!;
    const user = req.user!;
    const id = normalizeId(req.params.id);

    const { data: updated, error: rpcErr } = await recordReservationPayment(admin, id, amount, user.id);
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
  requireStaffOrAdmin,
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

    const { data, error } = await fulfilReservation(admin, id, user.id, finalPayment);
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
      details: { final_payment: finalPayment },
    });

    res.json(mapReservationRow(data as RawReservationRow));
    return;
  },
);

// ─── 6. Release Reservation (Owner Only) ─────────────────────────────────────
router.post(
  "/admin/reservations/:id/release",
  requireStaffOrAdmin,
  ownerOnly,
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
  requireStaffOrAdmin,
  ownerOnly,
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

export default router;
