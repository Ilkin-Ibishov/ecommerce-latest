import { Router, type Request, type Response } from "express";
import {
  MarkCourierUnitsNotReturnedBody,
  ReceiveCourierUnitsBody,
  WaiveCourierOwedBody,
} from "@workspace/api-zod";
import { requireTeam, guard, can } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";
import { courierUnitAction, type CourierUnitAction } from "../../lib/rpc";
import { param } from "../../lib/param";

// Units "with the courier" (S4 design note §1): after a cancel at ready_for_dispatch, a refusal at delivery or
// refused lines at delivery, the shop receives them back (staff or owner) or the owner marks them not returned
// and waives what the courier owes. The database checks the quantities, the owner and the store; this router
// checks the line is on the order in the path and hides amounts from staff.
const router = Router();

const BALANCE_COLUMNS =
  "order_id, item_id, product_title_snapshot, variant_title_snapshot, sku_snapshot, line_quantity, out_quantity, " +
  "received_quantity, not_returned_quantity, outstanding_quantity, owed_amount, waived_amount, last_event_at";
const OWNER_ONLY_FIELDS = ["owed_amount", "waived_amount"];
const LIST_LIMIT = 500;

type Row = Record<string, unknown>;

// #538 §9.2: owed and waived amounts need money.view.
function forViewer(row: Row, req: Request): Row {
  const out: Row = { ...row };
  for (const k of OWNER_ONLY_FIELDS) {
    out[k] = row[k] === null || row[k] === undefined ? null : Number(row[k]);
  }
  if (!can(req, "money.view")) for (const k of OWNER_ONLY_FIELDS) out[k] = null;
  return out;
}

router.get("/admin/courier-units", requireTeam, guard("GET /admin/courier-units"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const { data, error } = await admin
    .from("order_courier_balances")
    .select(BALANCE_COLUMNS)
    .or("outstanding_quantity.gt.0,owed_amount.gt.0")
    .order("last_event_at", { ascending: false })
    .limit(LIST_LIMIT);
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to list courier units" });
    return;
  }
  const rows = (data ?? []) as unknown as Row[];
  const orderIds = [...new Set(rows.map((r) => String(r.order_id)))];
  const orders = new Map<string, Row>();
  if (orderIds.length) {
    const { data: orderRows, error: orderErr } = await admin
      .from("orders")
      .select("id, order_number, customer_name, status")
      .in("id", orderIds);
    if (orderErr) {
      sendDbError(req, res, orderErr, { logMessage: "Failed to load orders for courier units" });
      return;
    }
    for (const o of orderRows ?? []) orders.set(String(o.id), o as unknown as Row);
  }
  const items = rows.map((r) => {
    const order = orders.get(String(r.order_id));
    return {
      ...forViewer(r, req),
      customer_name: (order?.customer_name as string | undefined) ?? null,
      order_status: (order?.status as string | undefined) ?? null,
      order_number: (order?.order_number as number | undefined) ?? null,
    };
  });
  res.json({ items });
});

/** The line must be on the order in the path and in the caller's store (storeDb filters by store). */
async function lineOnOrder(req: Request, res: Response, orderId: string, itemId: string): Promise<boolean> {
  const { data, error } = await req.admin!
    .from("order_items")
    .select("id")
    .eq("id", itemId)
    .eq("order_id", orderId)
    .maybeSingle();
  if (error) {
    if (error.code === "22P02") {
      res.status(400).json({ error: "invalid_order_id" });
      return false;
    }
    sendDbError(req, res, error, { logMessage: "Failed to load order line" });
    return false;
  }
  if (!data) {
    res.status(404).json({ error: "not_found" });
    return false;
  }
  return true;
}

async function runAction(
  req: Request,
  res: Response,
  fn: CourierUnitAction,
  itemId: string,
  arg: { quantity: number } | { note: string },
  auditAction: string,
): Promise<void> {
  const orderId = param(req, "id");
  if (!(await lineOnOrder(req, res, orderId, itemId))) return;
  const actorId = req.user!.id;
  const { data, error } = await courierUnitAction(req.admin!, fn, itemId, actorId, arg);
  if (error) {
    sendDbError(req, res, error, { logMessage: `Failed to run ${fn}` });
    return;
  }
  writeAudit({
    admin: req.admin!,
    req,
    actorId,
    action: auditAction,
    entityType: "order",
    entityId: orderId,
    details: { item_id: itemId, ...("quantity" in arg ? { quantity: arg.quantity } : {}) },
  });
  res.json(forViewer(data ?? { order_id: orderId, item_id: itemId, outstanding_quantity: 0 }, req));
}

const wholeQuantity = (q: number) => Number.isInteger(q);

router.post(
  "/admin/orders/:id/courier-units/receive",
  requireTeam,
  guard("POST /admin/orders/:id/courier-units/receive"),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = ReceiveCourierUnitsBody.safeParse(req.body);
    if (!parsed.success || !wholeQuantity(parsed.data.quantity)) {
      res.status(400).json({ error: "invalid_input" });
      return;
    }
    await runAction(req, res, "receive_courier_units", parsed.data.item_id, { quantity: parsed.data.quantity },
      "receive_courier_units");
  },
);

router.post(
  "/admin/orders/:id/courier-units/not-returned",
  requireTeam,
  guard("POST /admin/orders/:id/courier-units/not-returned"),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = MarkCourierUnitsNotReturnedBody.safeParse(req.body);
    if (!parsed.success || !wholeQuantity(parsed.data.quantity)) {
      res.status(400).json({ error: "invalid_input" });
      return;
    }
    await runAction(req, res, "mark_courier_units_not_returned", parsed.data.item_id,
      { quantity: parsed.data.quantity }, "mark_courier_units_not_returned");
  },
);

router.post(
  "/admin/orders/:id/courier-units/waive",
  requireTeam,
  guard("POST /admin/orders/:id/courier-units/waive"),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = WaiveCourierOwedBody.safeParse(req.body);
    if (!parsed.success || parsed.data.note.trim() === "") {
      res.status(400).json({ error: "waive_note_required" });
      return;
    }
    await runAction(req, res, "waive_courier_owed", parsed.data.item_id, { note: parsed.data.note.trim() },
      "waive_courier_owed");
  },
);

export default router;
