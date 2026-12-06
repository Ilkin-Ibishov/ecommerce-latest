import { Router, type Request, type Response } from "express";
import { requireStaffOrAdmin, ownerOnly } from "../../middlewares/requireStaffOrAdmin";
import { writeAudit } from "../../lib/audit";
import {
  createReservation,
  fulfilReservation,
  recordReservationPayment,
  updateReservationPrice,
  type RpcErrorLike,
} from "../../lib/rpc";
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

function mapReservationRpcError(res: Response, err: RpcErrorLike): void {
  const code = err.code ?? "";
  const msg = err.message ?? "Reservation operation failed";
  if (code === "ST016") {
    res.status(404).json({ error: msg, code });
    return;
  }
  if (code === "ST001" || code === "ST014" || code === "ST017" || code === "ST019" || code === "23505") {
    res.status(409).json({ error: msg, code });
    return;
  }
  if (code === "ST002" || code === "ST015" || code === "ST018" || code === "ST030" || code === "22P02") {
    res.status(400).json({ error: msg, code });
    return;
  }
  res.status(500).json({ error: msg, code: code || undefined });
}

// ─── 1. List Reservations (Staff & Admin) ───────────────────────────────────
router.get("/admin/reservations", requireStaffOrAdmin, async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const { status, search, variant_id } = req.query;

  let query = admin
    .from("reservations_view")
    .select(`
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
    `)
    .order("created_at", { ascending: false });

  if (typeof variant_id === "string" && variant_id) {
    query = query.eq("variant_id", variant_id);
  }

  const { data: reservations, error } = await query;
  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }

  let results = ((reservations ?? []) as unknown as RawReservationRow[]).map(mapReservationRow);

  if (typeof status === "string" && status) {
    results = results.filter((r) => r.effective_status === status);
  }

  if (typeof search === "string" && search.trim()) {
    const s = search.trim().toLowerCase();
    results = results.filter(
      (r) =>
        String(r.reservation_number ?? "").toLowerCase().includes(s) ||
        String(r.customer_name ?? "").toLowerCase().includes(s) ||
        String(r.customer_phone ?? "").toLowerCase().includes(s) ||
        String(r.product_title ?? "").toLowerCase().includes(s) ||
        String(r.variant_sku ?? "").toLowerCase().includes(s),
    );
  }

  res.json(results);
  return;
});

// ─── 2. Aged Reservations List (Owner Only) ─────────────────────────────────
router.get(
  "/admin/reservations/aged",
  requireStaffOrAdmin,
  ownerOnly,
  async (req: Request, res: Response): Promise<void> => {
    const admin = req.admin!;
    const rawDays = req.query.days ?? req.query.threshold_days;
    const parsedDays = rawDays ? parseInt(String(rawDays), 10) : 7;
    const days = Number.isFinite(parsedDays) && parsedDays > 0 ? parsedDays : 7;
    const thresholdDate = new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();

    const { data: reservations, error } = await admin
      .from("reservations_view")
      .select(`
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
      `)
      .order("created_at", { ascending: true });

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const allMapped = ((reservations ?? []) as unknown as RawReservationRow[]).map(mapReservationRow);

    const aged = allMapped.filter((r) => {
      if (r.effective_status === "expired") return true;
      const createdAt = typeof r.created_at === "string" ? r.created_at : "";
      if (r.effective_status === "active" && (!r.expires_at || createdAt <= thresholdDate)) {
        return createdAt <= thresholdDate;
      }
      return false;
    });

    res.json(aged);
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
    mapReservationRpcError(res, rpcErr ?? { message: "Failed to create reservation" });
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
      mapReservationRpcError(res, rpcErr ?? { message: "Failed to record payment" });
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
      mapReservationRpcError(res, (error as RpcErrorLike) ?? { message: "Fulfilment failed" });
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
      mapReservationRpcError(res, updateErr);
      return;
    }

    if (!updated) {
      const { data: existing, error: existingErr } = await admin
        .from("reservations")
        .select("id, status")
        .eq("id", id)
        .maybeSingle();
      if (existingErr) {
        mapReservationRpcError(res, existingErr);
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
      mapReservationRpcError(res, rpcErr ?? { message: "Failed to update reservation price" });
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
