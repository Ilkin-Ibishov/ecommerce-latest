import { Router } from "express";
import { z } from "zod";
import { MANAGE_ORDER_STATUSES, orderNo, parseOrderNumberSearch } from "@workspace/common";
import { UpdateOrderNotesBody, UpdateOrderStatusBody as GeneratedUpdateOrderStatusBody } from "@workspace/api-zod";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { confirmOrderWithWindow, isDeliveryWindowOk } from "../../lib/delivery-time";
import { requireTeam, guard, can } from "../../middlewares/requireTeam";
import { isNotificationAllowed, queueNotification } from "../../lib/notifications";
import { writeAudit } from "../../lib/audit";
import { captureServerEvent } from "../../lib/posthog";
import { cancelOrder, setOrderStatus, setOrderStatusWithFee, setPickupOrderDelivered } from "../../lib/rpc";
import { isOrderStatusTransitionAllowed, ORDER_STATUSES } from "../../lib/order-status";
import { sendDbError, sendInternalError } from "../../lib/db-error";
import { shortOnHandItems } from "../../lib/order-stock-errors";
import { escapeIlike, fetchAllPaged, parsePaginationQuery, parsePositiveIntParam, quotePostgrestValue } from "../../lib/pagination";
import { fetchAgedOrderHolds } from "../../services/order-aged-holds";
import { param } from "../../lib/param";
import { zodErrorText } from "../../lib/zod-error";

const router = Router();

const CSV_FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = CSV_FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildOrdersCsv(orders: Array<Record<string, unknown>>): string {
  const headers = ["Order No", "Status", "Customer Name", "Phone", "Address", "Notes", "Total (AZN)", "Discount (AZN)", "Delivery (AZN)", "Date",
    "Cancel reason", "Cancelled by"];
  const rows = orders.map((o) => [
    // #715: the store's running number ("1001"), the one staff say on the phone.
    orderNo({ id: String(o.id ?? ""), order_number: o.order_number as number | null | undefined }),
    o.status ?? "",
    o.customer_name ?? "",
    o.customer_phone ?? "",
    o.delivery_address ?? "",
    o.notes ?? "",
    Number(o.total_azn).toFixed(2),
    Number(o.discount_azn ?? 0).toFixed(2),
    o.delivery_fee_azn == null ? "" : Number(o.delivery_fee_azn).toFixed(2),
    new Date(String(o.created_at)).toLocaleString("az-AZ"),
    // #497: why and who for a cancelled order.
    o.cancel_reason ?? "",
    o.cancelled_by_role ?? "",
  ]);
  return [headers.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\n");
}

const OrdersExportQuerySchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  from: z.string().trim().optional(),
  to: z.string().trim().optional(),
  q: z.string().trim().optional(),
});

const EXPORT_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXPORT_SHORT_HEX_RE = /^#?([0-9a-f]{8})$/i;

function buildExportOrderSearchOrFilter(rawSearch: string): string {
  const trimmed = rawSearch.trim();
  const term = quotePostgrestValue(`%${escapeIlike(trimmed)}%`);
  const clauses = [`customer_name.ilike.${term}`, `customer_phone.ilike.${term}`];
  const bare = trimmed.startsWith("#") ? trimmed.slice(1) : trimmed;
  // #715: "1001" or "#1001" finds the order by its number; the old 8-character code still works.
  const number = parseOrderNumberSearch(trimmed);
  if (number !== null) clauses.push(`order_number.eq.${number}`);
  if (EXPORT_UUID_RE.test(bare)) {
    clauses.push(`id.eq.${bare.toLowerCase()}`);
  } else {
    const m = EXPORT_SHORT_HEX_RE.exec(trimmed);
    if (m) {
      const hex = m[1].toLowerCase();
      clauses.push(
        `and(id.gte.${hex}-0000-0000-0000-000000000000,id.lte.${hex}-ffff-ffff-ffff-ffffffffffff)`,
      );
    }
  }
  return clauses.join(",");
}

// GET /admin/orders/export — CSV download (must be before /:id routes)
router.get("/admin/orders/export", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const rawQuery: Record<string, unknown> = {};
  for (const k of ["status", "from", "to", "q"] as const) {
    const v = req.query[k];
    if (typeof v === "string" && v.trim() !== "") rawQuery[k] = v.trim();
    else if (v !== undefined && v !== "") rawQuery[k] = v;
  }
  const parsedQuery = OrdersExportQuerySchema.safeParse(rawQuery);
  if (!parsedQuery.success) {
    res.status(400).json({ error: "Invalid export query parameters" });
    return;
  }
  const { status, from, to, q } = parsedQuery.data;

  let fromIso: string | null = null;
  if (from) {
    const d = new Date(from);
    if (Number.isNaN(d.getTime())) {
      res.status(400).json({ error: "Invalid from date" });
      return;
    }
    fromIso = d.toISOString();
  }
  let toIso: string | null = null;
  if (to) {
    const d = new Date(to);
    if (Number.isNaN(d.getTime())) {
      res.status(400).json({ error: "Invalid to date" });
      return;
    }
    toIso = d.toISOString();
  }

  const { data: orders, error } = await fetchAllPaged<Record<string, unknown>>(async (rangeFrom, rangeTo) => {
    let query = ctx.admin
      .from("orders")
      .select("id, order_number, status, total_azn, discount_azn, delivery_fee_azn, customer_name, customer_phone, delivery_address, notes, created_at")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(rangeFrom, rangeTo);
    if (status) query = query.eq("status", status);
    if (fromIso) query = query.gte("created_at", fromIso);
    if (toIso) query = query.lte("created_at", toIso);
    if (q) query = query.or(buildExportOrderSearchOrFilter(q));
    return await query;
  });
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  // #497: why and who for the cancelled ones, kept apart from the order so a customer never reads it.
  const cancelledIds = orders.filter((o) => o.status === "cancelled").map((o) => String(o.id));
  const cancels = new Map<string, { reason: string | null; cancelled_by_role: string }>();
  for (let i = 0; i < cancelledIds.length; i += 200) {
    const { data: rows, error: cancelErr } = await ctx.admin
      .from("order_cancellations")
      .select("order_id, reason, cancelled_by_role")
      .in("order_id", cancelledIds.slice(i, i + 200));
    if (cancelErr) {
      sendDbError(req, res, cancelErr);
      return;
    }
    for (const r of rows ?? []) cancels.set(r.order_id, { reason: r.reason, cancelled_by_role: r.cancelled_by_role });
  }
  const csv = buildOrdersCsv(orders.map((o) => {
    const c = cancels.get(String(o.id));
    return c ? { ...o, cancel_reason: c.reason, cancelled_by_role: c.cancelled_by_role } : o;
  }));
  const filename = `orders-${new Date().toISOString().slice(0, 10)}.csv`;
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send("\uFEFF" + csv); // BOM for Excel UTF-8
});

// GET /admin/orders/aged-holds — read-time list of pending/phone_verified orders holding stock past N hours (#440)
router.get("/admin/orders/aged-holds", requireTeam, guard("GET /admin/orders/aged-holds"), async (req, res): Promise<void> => {
  const parsed = parsePaginationQuery(req.query);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const hours = parsePositiveIntParam(req.query.hours, 48, "hours", { max: 8760 });
  if (!hours.ok) {
    res.status(400).json({ error: hours.error });
    return;
  }
  const rawCountOnly = req.query.count_only;
  let countOnly = false;
  if (rawCountOnly !== undefined && rawCountOnly !== "") {
    if (rawCountOnly === "true" || rawCountOnly === "1") countOnly = true;
    else if (rawCountOnly === "false" || rawCountOnly === "0") countOnly = false;
    else {
      res.status(400).json({ error: "count_only must be a boolean" });
      return;
    }
  }

  const result = await fetchAgedOrderHolds(req.admin!, {
    hours: hours.value,
    limit: parsed.data.limit,
    offset: parsed.data.offset,
    countOnly,
  });
  if (!result.ok) {
    sendDbError(req, res, result.error, { logMessage: result.stage });
    return;
  }
  res.json(result.data);
  return;
});

// Shape comes from the OpenAPI spec (generated); the refinement is the handler's own rule.
const UpdateOrderStatusBody = GeneratedUpdateOrderStatusBody.refine((data) => data.status !== undefined || data.delivery_fee_azn !== undefined, {
    message: "At least one of status or delivery_fee_azn must be provided",
  })
  // S4: refused lines are whole units and only go with delivered (the database checks the rest, ST071).
  .refine((data) => (data.refused_lines ?? []).every((l) => Number.isInteger(l.quantity)), {
    message: "refused_lines quantities must be whole numbers",
  })
  .refine((data) => data.refused_lines === undefined || data.status === "delivered", {
    message: "refused_lines are only accepted with status delivered",
  })
  // S7 (#346): a pickup order's payment at the shop goes with delivered, not with refused lines or a fee.
  .refine((data) => data.pickup_payment_method === undefined
    || (data.status === "delivered" && data.refused_lines === undefined && data.delivery_fee_azn === undefined), {
    message: "pickup_payment_method is only accepted with status delivered, without refused lines or a fee",
  })
  // #497: a cancel's reason goes only with status cancelled, without a fee.
  .refine((data) => data.cancel_reason === undefined || (data.status === "cancelled" && data.delivery_fee_azn === undefined), {
    message: "cancel_reason is only accepted with status cancelled, without a fee",
  });

// S10 (rules §1): orders.manage moves an order along its delivery; any other status (a cancel, back to pending) needs
// orders.cancel and a typed fee needs orders.delivery_fee (#538 §4.3, §9.2). The admin UI reads the same list (#543).
const MANAGE_STATUSES: ReadonlySet<string> = new Set(MANAGE_ORDER_STATUSES);

router.patch("/admin/orders/:id/status", requireTeam, guard("PATCH /admin/orders/:id/status"), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const rawId = param(req, "id");
  const parsed = UpdateOrderStatusBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: zodErrorText(parsed.error) });
    return;
  }
  const { status, delivery_fee_azn, refused_lines, pickup_payment_method, cancel_reason, delivery_window } = parsed.data;
  if (delivery_window !== undefined) {
    if (status !== "phone_verified") {
      res.status(400).json({ error: "delivery_window_only_at_acceptance" });
      return;
    }
    if (!isDeliveryWindowOk(delivery_window)) {
      res.status(400).json({ error: "invalid_delivery_window" });
      return;
    }
  }
  // #493: a failed delivery attempt needs its reason, which the attempt endpoint records (#496), not a bare status.
  if (status === "delivery_failed") {
    res.status(409).json({ error: "invalid_status_transition" });
    return;
  }
  if ((delivery_fee_azn !== undefined && !can(req, "orders.delivery_fee"))
    || (status !== undefined && !MANAGE_STATUSES.has(status) && !can(req, "orders.cancel"))) {
    res.status(403).json({ error: "missing_permission" });
    return;
  }
  // #497 (BR-16): a cancel from the order desk always says why.
  if (status === "cancelled" && (cancel_reason === undefined || cancel_reason.trim() === "")) {
    res.status(400).json({ error: "cancel_reason_required" });
    return;
  }
  const admin = ctx.admin;

  // Pre-validate status transition before committing delivery_fee_azn or delivery_window.
  if (status !== undefined && (delivery_fee_azn !== undefined || delivery_window !== undefined)) {
    const { data: current, error: curErr } = await admin
      .from("orders")
      .select("id, status, is_pickup")
      .eq("id", rawId)
      .maybeSingle();

    if (curErr) {
      if (curErr.code === "22P02") {
        res.status(400).json({ error: "invalid_order_id" });
        return;
      }
      sendDbError(req, res, curErr);
      return;
    }
    if (!current) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    if (delivery_window !== undefined && current.status !== "pending") {
      res.status(400).json({ error: "delivery_window_only_at_acceptance" });
      return;
    }
    // The store's preparing setting is the database's to check; the pre-check only knows the order's own kind.
    if (!isOrderStatusTransitionAllowed(current.status, status, { isPickup: current.is_pickup === true, preparingEnabled: true })) {
      res.status(409).json({ error: "invalid_status_transition" });
      return;
    }
  }

  // 1. Fee alone -> set_order_delivery_fee RPC (returns old_fee/new_fee; equal when nothing changed). A fee sent with
  //    a status goes in the status call below, in one transaction, so a refused step saves no fee (S4 audit #6).
  const toQ = (v: unknown) => (v === null || v === undefined ? null : Math.round(Number(v) * 100));
  let feeChanged = false;
  if (delivery_fee_azn !== undefined && status === undefined) {
    const { data: feeRows, error: feeErr } = await admin.rpc("set_order_delivery_fee", {
      p_actor: ctx.user.id,
      p_order: rawId,
      p_fee: Number(delivery_fee_azn),
    });

    if (feeErr) {
      if (feeErr.code === "ST050" || feeErr.message?.includes("ST050")) {
        res.status(404).json({ error: "not_found" });
        return;
      }
      if (feeErr.code === "ST051" || feeErr.message?.includes("ST051")) {
        res.status(409).json({ error: "fee_closed" });
        return;
      }
      if (feeErr.code === "DL010") {
        res.status(409).json({ error: "fee_from_delivery_method", code: "DL010" });
        return;
      }
      if (feeErr.code === "22P02") {
        res.status(400).json({ error: "invalid_order_id" });
        return;
      }
      sendDbError(req, res, feeErr);
      return;
    }
    const feeRow = Array.isArray(feeRows) ? feeRows[0] : feeRows;
    feeChanged = feeRow ? toQ(feeRow.old_fee) !== toQ(feeRow.new_fee) : true;
  }

  // 2. Status present -> atomic transition + history + the order's stock steps (S4) in one RPC, with the fee when sent
  let oldStatus: string | null = null;
  let currentFee: number | null = null;
  let currentTotal: number | null = null;

  if (status !== undefined) {
    const withWindow = delivery_window !== undefined
      ? await confirmOrderWithWindow(
          admin,
          rawId,
          ctx.user.id,
          delivery_window,
          delivery_fee_azn !== undefined ? Number(delivery_fee_azn) : undefined,
        )
      : null;
    const withFee = !withWindow && delivery_fee_azn !== undefined
      ? await setOrderStatusWithFee(admin, rawId, status, ctx.user.id, Number(delivery_fee_azn), refused_lines)
      : null;
    const { data: statusRes, error: statusErr } = withWindow
      ?? withFee
      ?? (pickup_payment_method !== undefined
        ? await setPickupOrderDelivered(admin, rawId, pickup_payment_method, ctx.user.id)
        : status === "cancelled" && cancel_reason !== undefined
          ? await cancelOrder(admin, rawId, ctx.user.id, cancel_reason.trim())
          : await setOrderStatus(admin, rawId, status, ctx.user.id, refused_lines));
    if (withWindow?.data && delivery_fee_azn !== undefined) {
      feeChanged = toQ(withWindow.data.old_fee) !== toQ(withWindow.data.delivery_fee_azn);
    } else if (withFee?.data) {
      feeChanged = toQ(withFee.data.old_fee) !== toQ(withFee.data.new_fee);
    }

    if (statusErr) {
      const code = statusErr.code ?? "";
      const msg = statusErr.message ?? "";
      if (code === "ST070" || msg.includes("ST070")) {
        res.status(409).json({ error: "short_on_hand", code: "ST070", items: shortOnHandItems(statusErr.details) });
        return;
      }
      if (code === "ST071" || msg.includes("ST071")) {
        res.status(400).json({ error: "invalid_refused_lines", code: "ST071" });
        return;
      }
      if (code === "ST050" || msg.includes("ST050")) {
        res.status(404).json({ error: "not_found" });
        return;
      }
      if (code === "ST052" || msg.includes("ST052")) {
        res.status(409).json({ error: "invalid_status_transition" });
        return;
      }
      if (code === "ST051" || msg.includes("ST051")) {
        res.status(409).json({ error: "fee_closed" });
        return;
      }
      if (
        code === "ST053" ||
        code === "23514" ||
        msg.includes("ST053") ||
        msg.includes("chk_orders_fee_before_dispatch")
      ) {
        res.status(409).json({ error: "delivery_fee_required" });
        return;
      }
      // #497: an order on its way is cancelled by the owner with a reason.
      if (code === "DL039") {
        res.status(400).json({ error: "cancel_reason_required", code: "DL039" });
        return;
      }
      if (code === "DL044") {
        res.status(403).json({ error: "owner_only", code: "DL044" });
        return;
      }
      if (code === "ST054" || msg.includes("ST054")) {
        res.status(400).json({ error: "actor_required" });
        return;
      }
      if (code === "22P02") {
        res.status(400).json({ error: "invalid_order_id" });
        return;
      }
      sendDbError(req, res, statusErr, { logMessage: "Failed to update order status" });
      return;
    }

    oldStatus = statusRes!.old_status;
    currentFee = statusRes!.delivery_fee_azn;
    currentTotal = statusRes!.total_azn;

    if (statusRes!.restocked_count > 0) {
      writeAudit({
        admin,
        req,
        actorId: ctx.user.id,
        action: "cancel_restock",
        entityType: "order",
        entityId: rawId,
        details: {
          old_status: oldStatus,
          status,
          restocked_count: statusRes!.restocked_count,
        },
      });
    }

    writeAudit({
      admin,
      req,
      actorId: ctx.user.id,
      action: "update_order_status",
      entityType: "order",
      entityId: rawId,
      details: { old_status: oldStatus, status, ...(cancel_reason?.trim() ? { cancel_reason: cancel_reason.trim() } : {}) },
    });
    captureServerEvent({
      distinctId: ctx.user.id,
      event: "order_status_changed",
      storeId: req.store?.id,
      properties: { order_id: rawId, from_status: oldStatus, to_status: status },
    });
  }

  // Read order contact/totals for notifications (and response when only fee changed)
  const { data: order, error: fetchErr } = await admin
    .from("orders")
    .select("id, customer_phone, status, delivery_fee_azn, total_azn")
    .eq("id", rawId)
    .single();

  if (fetchErr || !order) {
    res.status(404).json({ error: "not_found" });
    return;
  }

  if (currentFee === null) {
    currentFee =
      order.delivery_fee_azn !== null && order.delivery_fee_azn !== undefined
        ? Number(order.delivery_fee_azn)
        : null;
  }
  if (currentTotal === null) {
    currentTotal = Number(order.total_azn);
  }
  const effectiveOldStatus = oldStatus ?? order.status;

  // 3. Notifications (#615 Part A: customer receives only `shipped` with the final order).
  if (order.customer_phone && status === "shipped" && status !== effectiveOldStatus) {
    queueNotification({
      type: "status_changed",
      recipient: order.customer_phone,
      payload: {
        order_id: rawId,
        status,
        old_status: effectiveOldStatus,
        delivery_fee: currentFee,
        total: currentTotal,
      },
    }).catch(() => {});
  }

  res.json({ success: true, delivery_fee: currentFee, total: currentTotal });
  return;
});

// Task 08 — Admin notes on orders
router.patch("/admin/orders/:id/notes", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const rawId = param(req, "id");
  const parsed = UpdateOrderNotesBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: zodErrorText(parsed.error) });
    return;
  }

  const { data: order, error: orderErr } = await ctx.admin
    .from("orders")
    .select("id")
    .eq("id", rawId)
    .maybeSingle();
  if (orderErr) {
    sendDbError(req, res, orderErr);
    return;
  }
  if (!order) {
    res.status(404).json({ error: "not_found" });
    return;
  }

  const notes = parsed.data.notes.trim();
  const { error: writeErr } = notes === ""
    ? await ctx.admin.from("order_admin_notes").delete().eq("order_id", rawId)
    : await ctx.admin
        .from("order_admin_notes")
        .upsert(
          { order_id: rawId, notes, updated_at: new Date().toISOString() },
          { onConflict: "order_id" },
        );

  if (writeErr) {
    const msg = writeErr.message ?? "";
    if (writeErr.code || /_key|violates|column\s/i.test(msg)) {
      sendDbError(req, res, writeErr);
      return;
    }
    sendInternalError(req, res, { err: writeErr }, "Order notes write failed");
    return;
  }

  writeAudit({
    admin: ctx.admin,
    req,
    actorId: ctx.user.id,
    action: "update_order_notes",
    entityType: "order",
    entityId: rawId,
    details: { admin_notes: notes.slice(0, 100) },
  });
  res.json({ success: true });
  return;
});

router.get("/admin/orders/:id/notifications", requireAdmin, async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };

  try {
    const { data, error } = await (ctx.admin as any)
      .from("notifications")
      .select("*")
      .eq("payload->>order_id", req.params.id)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });
    if (error) throw error;
    // #615: the resend button shows only for a failed message that may still be sent (one rule, in notifications.ts).
    res.json((data ?? []).map((n: { status: string; type: string; payload: Record<string, unknown> | null }) => ({
      ...n,
      retryable: n.status === "failed" && isNotificationAllowed(n.type, n.payload),
    })));
  } catch (err) {
    req.log.warn({ err, orderId: req.params.id }, "Failed to fetch notifications");
    res.json([]);
  }
});

export default router;
