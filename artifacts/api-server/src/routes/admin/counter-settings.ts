import { Router, type Request, type Response } from "express";
import { UpdateCounterSettingsBody } from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { writeAudit } from "../../lib/audit";
import { sendDbError } from "../../lib/db-error";

// S6 till limits (docs/archive/design-notes/s6-till-payments.md §1.5, §4; rules §2, §5). A store without a saved row reads the
// defaults from counter_settings_effective. Sellers read them (the till warns before Complete); only the owner
// changes them, and every change is logged with the old and the new values.
const router = Router();

const FIELDS = [
  "discount_limit_pct", "allow_above_list", "above_list_max_pct", "debt_default_limit", "debt_overdue_days",
  "debt_cap_enabled", "debt_cap_amount", "card_to_card_label", "courier_debt_limit", "allow_zero_price_sale",
] as const;

async function current(req: Request) {
  return req.admin!.rpc("counter_settings_effective", { p_store_id: req.admin!.storeId });
}

router.get("/admin/counter/settings", requireTeam, guard("GET /admin/counter/settings"), async (req: Request, res: Response): Promise<void> => {
  const { data, error } = await current(req);
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  res.json(data);
});

router.put("/admin/counter/settings", requireTeam, guard("PUT /admin/counter/settings"), async (req: Request, res: Response): Promise<void> => {
  const parsed = UpdateCounterSettingsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_settings", details: parsed.error.issues });
    return;
  }
  const before = await current(req);
  if (before.error) {
    sendDbError(req, res, before.error);
    return;
  }
  const label = parsed.data.card_to_card_label?.trim() || null;
  const row = { ...parsed.data, card_to_card_label: label, updated_by: req.user!.id, updated_at: new Date().toISOString() };
  const { error } = await req.admin!.from("counter_settings").upsert(row, { onConflict: "store_id" });
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  const after = await current(req);
  if (after.error) {
    sendDbError(req, res, after.error);
    return;
  }
  const old = (before.data ?? {}) as Record<string, unknown>;
  const now = (after.data ?? {}) as Record<string, unknown>;
  const changed = FIELDS.filter((f) => String(old[f]) !== String(now[f]));
  if (changed.length) {
    writeAudit({
      admin: req.admin!, req, actorId: req.user!.id, action: "update_counter_settings", entityType: "counter_settings",
      entityId: req.admin!.storeId,
      details: { old: Object.fromEntries(changed.map((f) => [f, old[f]])), new: Object.fromEntries(changed.map((f) => [f, now[f]])) },
    });
  }
  res.json(after.data);
});

export default router;
