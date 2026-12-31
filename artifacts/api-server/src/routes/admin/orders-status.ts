import type { Router } from "express";
import { MANAGE_ORDER_STATUSES } from "@workspace/common";
import { UpdateOrderStatusBody as GeneratedUpdateOrderStatusBody } from "@workspace/api-zod";
import { confirmOrderWithWindow, isDeliveryWindowOk } from "../../lib/delivery-time";
import { requireTeam, guard, can } from "../../middlewares/requireTeam";
import { cancelOrder, setOrderStatus, setOrderStatusWithFee, setPickupOrderDelivered } from "../../lib/rpc";
import { isOrderStatusTransitionAllowed } from "../../lib/order-status";
import { sendDbError } from "../../lib/db-error";
import { deliveryFeeRefusal, orderStatusRefusal } from "../../lib/order-status-refusals";
import { param } from "../../lib/param";
import { zodErrorText } from "../../lib/zod-error";
import { answerOrderStatus, recordOrderStatusChange } from "./orders-status-effects";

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

/** Register PATCH /admin/orders/:id/status on the parent orders router (orders.ts fixes the order). */
export function registerOrderStatusRoutes(router: Router): void {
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
      const refusal = deliveryFeeRefusal(feeErr);
      if (refusal) {
        res.status(refusal.status).json(refusal.body);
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
      const refusal = orderStatusRefusal(statusErr);
      if (refusal) {
        res.status(refusal.status).json(refusal.body);
        return;
      }
      sendDbError(req, res, statusErr, { logMessage: "Failed to update order status" });
      return;
    }

    oldStatus = statusRes!.old_status;
    currentFee = statusRes!.delivery_fee_azn;
    currentTotal = statusRes!.total_azn;

    recordOrderStatusChange(req, admin, {
      orderId: rawId,
      actorId: ctx.user.id,
      oldStatus,
      status,
      restockedCount: statusRes!.restocked_count,
      cancelReason: cancel_reason,
    });
  }

  await answerOrderStatus(res, admin, rawId, { status, oldStatus, currentFee, currentTotal });
  return;
});
}
