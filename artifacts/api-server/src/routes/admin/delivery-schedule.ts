import { Router, type Request, type Response } from "express";
import {
  AddDeliveryClosedDayBody, CreateDeliverySlotBody, DeleteDeliverySlotParams, UpdateDeliverySlotBody, UpdateDeliverySlotParams,
} from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { extractDbErrorCode, sendDbError } from "../../lib/db-error";
import { isCalendarDate } from "../../lib/delivery-time";
import { bakuDate } from "../../lib/staff-invite";
import { param } from "../../lib/param";
import type { DbHandle } from "../../lib/store-db";

// #506, #508: the store's closed days and its hours ("slots") for pickup and for delivery. Owner only. The cutoff and
// the working weekdays are store settings (PATCH /admin/settings). Orders keep their own dates and hours, so a change
// here never moves an order. Every write answers with the whole schedule.
const router = Router();

async function sendSchedule(req: Request, res: Response, extra: Record<string, unknown> = {}): Promise<void> {
  const db = req.admin!;
  const [days, slots] = await Promise.all([
    db.from("delivery_closed_days").select("day, note").gte("day", bakuDate(new Date())).order("day"),
    db.from("delivery_slots").select("id, is_pickup, start_time, end_time, capacity")
      .order("is_pickup").order("start_time").order("end_time"),
  ]);
  if (days.error || slots.error) {
    sendDbError(req, res, days.error ?? slots.error, { logMessage: "Failed to load the delivery schedule" });
    return;
  }
  res.json({
    closed_days: days.data ?? [],
    slots: (slots.data ?? []).map((s) => ({
      id: s.id, is_pickup: s.is_pickup, start: s.start_time.slice(0, 5), end: s.end_time.slice(0, 5), capacity: s.capacity,
    })),
    ...extra,
  });
}

/** Open orders whose customer chose this day (E-03): the owner has to agree another day with them. */
async function affectedOrders(db: DbHandle, day: string): Promise<number> {
  const { count, error } = await db
    .from("orders")
    .select("id", { count: "exact", head: true })
    .eq("delivery_time_choice", "date")
    .eq("promised_from", day)
    .not("status", "in", "(delivered,cancelled,refused_at_delivery)");
  if (error) throw error;
  return count ?? 0;
}

function audit(req: Request, action: string, entityId: string | null, details: Record<string, unknown>): void {
  writeAudit({ admin: req.admin!, req, actorId: req.user!.id, action, entityType: "delivery_schedule", entityId, details });
}

/** 23505: the same hours exist already. 23514: the end is not after the start. 22P02: the limit is not a whole number. */
function sendSlotError(req: Request, res: Response, error: { code?: string; message?: string }): void {
  const code = extractDbErrorCode(error);
  if (code === "23505") res.status(409).json({ error: "delivery_slot_exists" });
  else if (code === "23514" || code === "22P02") res.status(400).json({ error: "invalid_delivery_slot" });
  else sendDbError(req, res, error, { logMessage: "Failed to save a delivery slot" });
}

router.get("/admin/delivery-schedule", requireTeam, guard("GET /admin/delivery-schedule"), async (req: Request, res: Response): Promise<void> => {
  await sendSchedule(req, res);
});

router.post("/admin/delivery-schedule/closed-days", requireTeam, guard("POST /admin/delivery-schedule/closed-days"), async (req: Request, res: Response): Promise<void> => {
  const parsed = AddDeliveryClosedDayBody.safeParse(req.body);
  if (!parsed.success || !isCalendarDate(parsed.data.day) || parsed.data.day < bakuDate(new Date())) {
    res.status(400).json({ error: "invalid_closed_day" });
    return;
  }
  const { day } = parsed.data;
  const note = parsed.data.note?.trim() || null;
  const { error } = await req.admin!.from("delivery_closed_days").insert({ day, note });
  // 23505: the day is closed already, so there is nothing to change.
  if (error && extractDbErrorCode(error) !== "23505") {
    sendDbError(req, res, error, { logMessage: "Failed to add a closed day" });
    return;
  }
  if (!error) audit(req, "add_delivery_closed_day", null, { day, note });
  await sendSchedule(req, res, { affected_orders: await affectedOrders(req.admin!, day) });
});

router.delete("/admin/delivery-schedule/closed-days/:day", requireTeam, guard("DELETE /admin/delivery-schedule/closed-days/:day"), async (req: Request, res: Response): Promise<void> => {
  const day = param(req, "day");
  if (!isCalendarDate(day)) {
    res.status(400).json({ error: "invalid_closed_day" });
    return;
  }
  const { data, error } = await req.admin!.from("delivery_closed_days").delete().eq("day", day).select("day");
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to remove a closed day" });
    return;
  }
  if (data?.length) audit(req, "remove_delivery_closed_day", null, { day });
  await sendSchedule(req, res);
});

router.post("/admin/delivery-schedule/slots", requireTeam, guard("POST /admin/delivery-schedule/slots"), async (req: Request, res: Response): Promise<void> => {
  const parsed = CreateDeliverySlotBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_delivery_slot" });
    return;
  }
  const { is_pickup, start, end, capacity } = parsed.data;
  const { data, error } = await req.admin!.from("delivery_slots")
    .insert({ is_pickup, start_time: start, end_time: end, capacity: capacity ?? null }).select("id");
  if (error) {
    sendSlotError(req, res, error);
    return;
  }
  audit(req, "add_delivery_slot", data?.[0]?.id ?? null, { is_pickup, start, end, capacity: capacity ?? null });
  await sendSchedule(req, res);
});

// Pickup or delivery is fixed: orders of one kind already hold places in the slot.
router.patch("/admin/delivery-schedule/slots/:id", requireTeam, guard("PATCH /admin/delivery-schedule/slots/:id"), async (req: Request, res: Response): Promise<void> => {
  const params = UpdateDeliverySlotParams.safeParse(req.params);
  const parsed = UpdateDeliverySlotBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: "invalid_delivery_slot" });
    return;
  }
  const { start, end, capacity } = parsed.data;
  const { data, error } = await req.admin!.from("delivery_slots")
    .update({ start_time: start, end_time: end, capacity: capacity ?? null }).eq("id", params.data.id).select("id");
  if (error) {
    sendSlotError(req, res, error);
    return;
  }
  if (!data?.length) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  audit(req, "update_delivery_slot", params.data.id, { start, end, capacity: capacity ?? null });
  await sendSchedule(req, res);
});

router.delete("/admin/delivery-schedule/slots/:id", requireTeam, guard("DELETE /admin/delivery-schedule/slots/:id"), async (req: Request, res: Response): Promise<void> => {
  const params = DeleteDeliverySlotParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "invalid_delivery_slot" });
    return;
  }
  const { data, error } = await req.admin!.from("delivery_slots").delete().eq("id", params.data.id).select("id");
  if (error) {
    sendDbError(req, res, error, { logMessage: "Failed to delete a delivery slot" });
    return;
  }
  if (!data?.length) {
    res.status(404).json({ error: "not_found" });
    return;
  }
  audit(req, "delete_delivery_slot", params.data.id, {});
  await sendSchedule(req, res);
});

export default router;
