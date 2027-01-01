import type { Router } from "express";
import { UpdateOrderNotesBody } from "@workspace/api-zod";
import { requireAdmin } from "../../middlewares/requireAdmin";
import { isNotificationAllowed } from "../../lib/notifications";
import { writeAudit } from "../../lib/audit";
import { sendDbError, sendInternalError } from "../../lib/db-error";
import { param } from "../../lib/param";
import { zodErrorText } from "../../lib/zod-error";

/**
 * Register what the order desk shows beside an order on the parent orders router (orders.ts fixes the order):
 * PATCH /admin/orders/:id/notes and GET /admin/orders/:id/notifications.
 */
export function registerOrderNotesRoutes(router: Router): void {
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
      .eq("payload->>order_id", param(req, "id"))
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });
    if (error) throw error;
    // #615: the resend button shows only for a failed message that may still be sent (one rule, in notifications.ts).
    res.json((data ?? []).map((n: { status: string; type: string; payload: Record<string, unknown> | null }) => ({
      ...n,
      retryable: n.status === "failed" && isNotificationAllowed(n.type, n.payload),
    })));
  } catch (err) {
    req.log.warn({ err, orderId: param(req, "id") }, "Failed to fetch notifications");
    res.json([]);
  }
});
}
