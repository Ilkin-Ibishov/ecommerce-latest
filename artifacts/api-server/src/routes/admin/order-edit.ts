import { Router, type Request, type Response } from "express";
import { EditOrderBody } from "@workspace/api-zod";
import type { Json } from "@workspace/supabase-types";
import { orderTotal } from "@workspace/order-pricing";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { boxLinesTotal, couponDiscount, priceLines, storeFee } from "../../services/order-lines-price";
import { writeAudit } from "../../lib/audit";
import { isStErrorCode, sendDbError } from "../../lib/db-error";
import { shortLines } from "../../services/order-short-lines";
import { param } from "../../lib/param";
import { chooseDelivery, loadDeliveryMethods } from "../../services/delivery-methods";
import { checkPackingEdit, packingMethodFee } from "../../services/packing-edit";
import { isValidTypedPhone } from "../../lib/otp";

// S9 (rules §4, design note s9-manual-orders §3): staff change an order before a courier is assigned. Kept lines keep
// their price; a new line takes the current list price (one already on a kept line adds to it); the order's coupon
// discount and the fee follow the new subtotal (the order's delivery method since S10, else the store's fee rule; a store
// with no fee rule keeps the order's fee); city and method may change too (S10); a contact-only
// edit changes no money. preview
// answers the totals without saving; saving new lines needs the total staff saw. edit_order does the rest in one
// transaction (status, holds, "confirm again"). #499 (BR-20): while the order is preparing or ready_for_dispatch only
// the lines change, with a reason, a stock reason and the customer's yes; edit_packed_order corrects the stock.
const router = Router();

const EDITABLE = new Set(["pending", "phone_verified"]);
const PACKING = new Set(["preparing", "ready_for_dispatch"]);
const cents = (n: number) => Math.round(n * 100);

type Line = Record<string, unknown> & { line_total: number };

router.patch("/admin/orders/:id", requireTeam, guard("PATCH /admin/orders/:id"), async (req: Request, res: Response): Promise<void> => {
  const parsed = EditOrderBody.safeParse(req.body);
  const body = parsed.success ? parsed.data : null;
  const badLine = body?.items?.some((l) => !Number.isInteger(l.quantity) || (!l.item_id && !l.product_id));
  const changesDelivery = body ? body.city !== undefined || body.delivery_method_id !== undefined : false;
  if (!body || badLine || (!body.items && !body.contact && !changesDelivery)) {
    res.status(400).json({ error: "invalid_input" });
    return;
  }
  const orderId = param(req, "id");
  const db = req.admin!;
  const { data: order, error: orderErr } = await db
    .from("orders")
    .select("id, status, customer_phone, delivery_address, total_azn, confirmed_total, discount_azn, delivery_fee_azn, coupon_id, city, delivery_method_id, delivery_method_name")
    .eq("id", orderId)
    .maybeSingle();
  if (orderErr) {
    sendDbError(req, res, orderErr, { logMessage: "Failed to load order for edit" });
    return;
  }
  if (!order) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  const packing = PACKING.has(order.status);
  if (!EDITABLE.has(order.status) && !packing) {
    res.status(409).json({ error: "order_not_editable", code: "OR001" });
    return;
  }
  const packingRefusal = packing ? checkPackingEdit(body, changesDelivery, req.userRole) : null;
  if (packingRefusal) {
    res.status(packingRefusal.status).json(packingRefusal.body);
    return;
  }
  // An unchanged phone saves as it is, so an old order with a bad phone can still be edited.
  const newPhone = body.contact?.customer_phone?.trim();
  if (newPhone !== undefined && newPhone !== (order.customer_phone ?? "").trim() && !isValidTypedPhone(newPhone)) {
    res.status(400).json({ error: "invalid_phone" });
    return;
  }

  const { data: current, error: linesErr } = await db
    .from("order_items")
    .select("id, variant_id, product_price_snapshot, product_title_snapshot, sku_snapshot, line_total")
    .eq("order_id", orderId);
  if (linesErr || !current) {
    sendDbError(req, res, linesErr, { logMessage: "Failed to load order lines for edit" });
    return;
  }

  // The new list: kept lines (with their own price) and new lines priced now; a new line for a kept variant adds to it.
  let items: Line[] | null = null;
  let couponBase: { variant_id: string | null; line_total: number }[] = [];
  if (body.items) {
    const byId = new Map(current.map((l) => [l.id, l]));
    const kept = new Map<string, { item_id: string; quantity: number; price: number; variant_id: string | null }>();
    for (const l of body.items.filter((x) => x.item_id)) {
      const row = byId.get(l.item_id!);
      if (!row || kept.has(row.id)) {
        res.status(404).json({ error: "not_found", code: "OR012" });
        return;
      }
      kept.set(row.id, { item_id: row.id, quantity: l.quantity, price: Number(row.product_price_snapshot), variant_id: row.variant_id });
    }
    const priced = await priceLines(db, body.items.filter((x) => !x.item_id).map((l) => ({
      product_id: l.product_id!, variant_id: l.variant_id, quantity: l.quantity,
    })));
    if (!priced.ok) {
      res.status(priced.status).json(priced.body);
      return;
    }
    const fresh: Line[] = [];
    for (const p of priced.items) {
      const into = [...kept.values()].find((k) => k.variant_id !== null && k.variant_id === p.variant_id);
      if (into) into.quantity += p.quantity;
      else fresh.push({ ...p });
    }
    if ([...kept.values()].some((k) => k.quantity > 99)) {
      res.status(400).json({ error: "invalid_input" });
      return;
    }
    items = [
      ...[...kept.values()].map((k) => ({ item_id: k.item_id, quantity: k.quantity, line_total: cents(k.price * k.quantity) / 100 })),
      ...fresh,
    ];
    couponBase = [
      ...[...kept.values()].map((k) => ({ variant_id: k.variant_id, line_total: cents(k.price * k.quantity) / 100 })),
      ...fresh.map((f) => ({ variant_id: (f.variant_id as string | null | undefined) ?? null, line_total: Number(f.line_total) })),
    ];
  }

  const subtotal = items
    ? items.reduce((s, l) => s + cents(Number(l.line_total)), 0) / 100
    : current.reduce((s, l) => s + cents(Number(l.line_total)), 0) / 100;
  // A contact-only edit leaves the money as it is.
  const discount = items
    ? await couponDiscount(db, order.coupon_id, subtotal, await boxLinesTotal(db, couponBase))
    : Number(order.discount_azn ?? 0);
  // S10: an order placed with a delivery method (or given one now) takes its fee from the method, recomputed on a
  // change of lines or delivery; the database prices it again. Other orders keep the store's old fee rule.
  const methodMode = changesDelivery || Boolean(order.delivery_method_name);
  const moneyChanges = Boolean(items) || changesDelivery;
  let delivery: { city: string | null; methodId: string } | null = null;
  let ruleFee: number | null = null;
  if (packing && order.delivery_method_id) {
    ruleFee = await packingMethodFee(db, order.delivery_method_id, Math.max(0, subtotal - discount));
  } else if (packing) {
    // A method deleted since keeps the order's fee; only an order that never had a method takes the store's rule.
    ruleFee = order.delivery_method_name ? null : await storeFee(db, subtotal);
  } else if (methodMode && moneyChanges) {
    const city = body.city ?? order.city;
    const methodId = body.delivery_method_id ?? order.delivery_method_id;
    const choice = chooseDelivery(await loadDeliveryMethods(db), city, methodId, Math.max(0, subtotal - discount));
    if (choice.kind !== "ok") {
      const refusal = choice.kind === "refused" ? choice : { status: 400, body: { error: "delivery_required" } };
      res.status(refusal.status).json(refusal.body);
      return;
    }
    delivery = { city: choice.city, methodId: choice.method.id };
    ruleFee = choice.fee;
  } else if (items && !methodMode) {
    ruleFee = await storeFee(db, subtotal);
  }
  const fee = ruleFee ?? (order.delivery_fee_azn === null ? null : Number(order.delivery_fee_azn));
  const newTotal = orderTotal(subtotal, discount, fee ?? 0);
  const oldTotal = Number(order.total_azn);
  const answer = {
    status: order.status,
    old_total: oldTotal,
    new_total: newTotal,
    subtotal,
    discount,
    delivery_fee: fee,
    // Against the total the customer agreed to: an earlier raise may still wait for their yes.
    reconfirm: (order.status === "phone_verified" || packing) && cents(newTotal) > cents(Number(order.confirmed_total ?? oldTotal)),
  };
  if (body.preview) {
    res.json({ ...answer, preview: true });
    return;
  }
  if (moneyChanges && (typeof body.displayed_total !== "number" || cents(body.displayed_total) !== cents(newTotal))) {
    res.status(409).json({ error: "total_changed", ...answer, preview: true });
    return;
  }

  // #504: a new delivery address goes through change_order_address, so the change is kept in the order's address
  // history like any other; edit_order then saves the rest of the contact.
  let contact = body.contact ?? null;
  const newAddress = contact?.delivery_address?.trim();
  if (contact && newAddress !== undefined) {
    const { delivery_address: _moved, ...rest } = contact;
    if (newAddress && newAddress !== (order.delivery_address ?? "").trim()) {
      const { error: addrErr } = await db.rpc("change_order_address", {
        p_order: orderId,
        p_actor: req.user!.id,
        p_address: { delivery_address: newAddress } as unknown as Json,
      });
      if (addrErr) {
        sendDbError(req, res, addrErr, { logMessage: "Failed to change the order address" });
        return;
      }
      contact = Object.keys(rest).length > 0 ? rest : null;
    } else if (newAddress) {
      contact = Object.keys(rest).length > 0 ? rest : null;
    }
  }
  const common = {
    p_order: orderId,
    p_actor: req.user!.id,
    p_contact: contact as unknown as Json,
    p_items: (items ?? null) as unknown as Json,
    p_subtotal: subtotal,
    p_discount: discount,
  };
  const { data, error } = packing
    ? await db.rpc("edit_packed_order", {
        p_order: orderId, p_actor: req.user!.id, p_items: common.p_items, p_subtotal: subtotal, p_discount: discount,
        p_set_fee: ruleFee !== null, p_fee: ruleFee ?? 0,
        p_reason: body.packing!.reason.trim(), p_stock_reason: body.packing!.stock_reason,
      })
    : delivery
      ? await db.rpc("edit_order_with_delivery", { ...common, p_city: delivery.city, p_method: delivery.methodId })
      : await db.rpc("edit_order", { ...common, p_set_fee: ruleFee !== null, p_fee: ruleFee ?? 0 });
  if (error) {
    if (packing && isStErrorCode(error, "ST014")) {
      // A ready order needs only the extra units: the database names the first short variant.
      res.status(409).json({ error: "insufficient_available_stock", code: "ST014" });
      return;
    }
    if (items && isStErrorCode(error, "ST014")) {
      // Name every short line; the order's own holds count as free, since the edit releases them first.
      const byId = new Map(current.map((l) => [l.id, l]));
      const label = (title: unknown, sku: unknown) => (sku ? `${String(title)} (${String(sku)})` : String(title));
      const wanted = items.map((l) => {
        const kept = typeof l.item_id === "string" ? byId.get(l.item_id) : undefined;
        return kept
          ? { variant_id: kept.variant_id, quantity: Number(l.quantity), title: label(kept.product_title_snapshot, kept.sku_snapshot) }
          : { variant_id: (l.variant_id as string | null) ?? null, quantity: Number(l.quantity), title: label(l.product_title_snapshot, l.sku_snapshot) };
      });
      const short = await shortLines(db, wanted, current.map((l) => l.id));
      res.status(409).json({ error: "insufficient_available_stock", code: "ST014", items: short });
      return;
    }
    sendDbError(req, res, error, { logMessage: "Failed to edit order" });
    return;
  }
  const saved = (data ?? {}) as { new_total?: number; reconfirm?: boolean };
  // A packing change is written to the audit log by edit_packed_order itself, with its reason.
  if (!packing) writeAudit({
    admin: db,
    req,
    actorId: req.user!.id,
    action: "edit_order",
    entityType: "order",
    entityId: orderId,
    details: {
      contact: body.contact ? Object.keys(body.contact) : [],
      delivery: delivery ? { city: delivery.city, method_id: delivery.methodId } : null,
      lines: items ? items.length : null,
      old_total: oldTotal,
      new_total: Number(saved.new_total ?? newTotal),
    },
  });
  res.json({ ...answer, new_total: Number(saved.new_total ?? newTotal), reconfirm: Boolean(saved.reconfirm), preview: false });
});

export default router;
