import type { IRouter, Request, Response } from "express";
import { requireCourier } from "../middlewares/requireCourier";
import { platformStatus } from "../middlewares/platformStatus";
import { sendDbError } from "../lib/db-error";
import { addressDetailsOf } from "../lib/address-details";
import { scheduleOf } from "../lib/delivery-time";

// S10 (rules §1, roles-and-permissions §4): the courier's own deliveries. Open ones (ready, shipped, failed) and
// those finished in the last 24 hours; the customer's phone is shown only while the delivery is open. The amount to
// collect is the total minus transfers recorded on the order (S9).

const OPEN = ["ready_for_dispatch", "shipped", "delivery_failed"] as const;
const DONE = ["delivered", "refused_at_delivery", "cancelled"] as const;
const isOpen = (s: string): boolean => (OPEN as readonly string[]).includes(s);
const DAY_MS = 24 * 60 * 60 * 1000;
const cents = (n: number) => Math.round(n * 100);

/** Register GET /courier/orders on the courier router (courier.ts registers it first). */
export function registerCourierOrdersListRoutes(router: IRouter): void {
router.get("/courier/orders", platformStatus("admin_read"), requireCourier, async (req: Request, res: Response): Promise<void> => {
  const db = req.admin!;
  const since = new Date(Date.now() - DAY_MS).toISOString();
  const { data: orders, error } = await db
    .from("orders")
    .select("id, order_number, status, customer_name, customer_phone, delivery_address, building, entrance, floor, apartment, landmark, delivery_lat, delivery_lng, address_changed_at, city, delivery_method_name, promised_from, promised_to, delivery_time_choice, delivery_slot_start, delivery_slot_end, next_delivery_date, notes, courier_note, total_azn, created_at, updated_at, order_items(id, product_title_snapshot, variant_title_snapshot, quantity)")
    .eq("courier_id", req.user!.id)
    .or(`status.in.(${OPEN.join(",")}),and(status.in.(${DONE.join(",")}),updated_at.gte."${since}")`)
    .order("created_at", { ascending: true })
    .limit(200);
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to list courier orders" });
    return;
  }
  const ids = (orders ?? []).map((o) => o.id);
  const paid = new Map<string, number>();
  if (ids.length > 0) {
    const { data: transfers, error: tErr } = await db.from("order_transfers").select("order_id, amount").in("order_id", ids).is("voided_at", null);
    if (tErr) {
      sendDbError(req, res, tErr, { logMessage: "Failed to read order transfers" });
      return;
    }
    for (const t of transfers ?? []) paid.set(t.order_id, (paid.get(t.order_id) ?? 0) + cents(Number(t.amount)));
  }
  // #287: who receives a gift and who the courier calls first, read only for the open deliveries.
  const openIds = (orders ?? []).filter((o) => isOpen(o.status)).map((o) => o.id);
  const gifts = new Map<string, { recipient_name: string; recipient_phone: string; call_first: string; hide_prices: boolean; payer: string }>();
  if (openIds.length > 0) {
    const { data: giftRows, error: gErr } = await db
      .from("order_recipients")
      .select("order_id, recipient_name, recipient_phone, call_first, hide_prices, payer")
      .in("order_id", openIds);
    if (gErr) {
      sendDbError(req, res, gErr, { logMessage: "Failed to read gift recipients" });
      return;
    }
    for (const { order_id, ...gift } of giftRows ?? []) gifts.set(order_id, gift);
  }
  const rows = (orders ?? []).map((o) => {
    const open = isOpen(o.status);
    const total = Number(o.total_azn);
    return {
      id: o.id,
      // #715: the store's running number, the one the courier says on the phone.
      order_number: o.order_number,
      status: o.status,
      customer_name: o.customer_name,
      customer_phone: open ? o.customer_phone : null,
      delivery_address: o.delivery_address,
      address_details: open ? addressDetailsOf(o) : null,
      // #503: the pin, like the details, only while the delivery is open (BR-19).
      location: open && o.delivery_lat !== null && o.delivery_lng !== null
        ? { lat: Number(o.delivery_lat), lng: Number(o.delivery_lng) }
        : null,
      // #504: when staff last changed the address, so the courier sees the change.
      address_changed_at: open ? o.address_changed_at : null,
      city: o.city,
      delivery_method_name: o.delivery_method_name,
      // #506, #508: when the customer expects it; next_delivery_date is the new day after a failed attempt (#496).
      ...scheduleOf(o),
      next_delivery_date: o.next_delivery_date ?? null,
      notes: o.notes,
      courier_note: o.courier_note,
      total,
      to_collect: Math.max(0, cents(total) - (paid.get(o.id) ?? 0)) / 100,
      gift: open ? gifts.get(o.id) ?? null : null,
      created_at: o.created_at,
      updated_at: o.updated_at,
      items: (o.order_items ?? []).map((i) => ({
        id: i.id,
        title: i.variant_title_snapshot && i.variant_title_snapshot !== i.product_title_snapshot
          ? `${i.product_title_snapshot} (${i.variant_title_snapshot})`
          : i.product_title_snapshot,
        quantity: i.quantity,
      })),
    };
  });
  rows.sort((a, b) => Number(!isOpen(a.status)) - Number(!isOpen(b.status)));
  res.json(rows);
});
}
