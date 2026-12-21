import { Router, type Request, type Response } from "express";
import { GetLossReportQueryParams } from "@workspace/api-zod";
import { storeDb } from "../../lib/store-db";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { sendDbError } from "../../lib/db-error";

const router = Router();

const SHOP_UTC_OFFSET_MINUTES = 240; // Asia/Baku (UTC+4, no daylight saving)
const DAY_MS = 86_400_000;

interface LossReportRpcRow {
  actor_id: string | null;
  kind: string;
  reason: string | null;
  units: number | string;
  value: number | string;
}

interface LossReportDb {
  rpc(
    fn: "get_loss_report",
    args: { p_from: string; p_to: string },
  ): Promise<{ data: LossReportRpcRow[] | null; error: { message: string; code?: string } | null }>;
}

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** This week in Baku, Monday to Sunday (G-S4-6). */
export function bakuWeek(nowMs: number): { from: string; to: string } {
  const bakuMidnight = Math.floor((nowMs + SHOP_UTC_OFFSET_MINUTES * 60_000) / DAY_MS) * DAY_MS;
  const weekday = (new Date(bakuMidnight).getUTCDay() + 6) % 7; // Monday = 0
  const monday = bakuMidnight - weekday * DAY_MS;
  return { from: isoDay(monday), to: isoDay(monday + 6 * DAY_MS) };
}

function isRealDay(day: string): boolean {
  const ms = Date.parse(`${day}T00:00:00Z`);
  return !Number.isNaN(ms) && isoDay(ms) === day;
}

// GET /admin/reports/losses?from&to (Owner-Only, S4 §4): who lost what, per staff member and reason.
router.get("/admin/reports/losses", requireTeam, guard("GET /admin/reports/losses"), async (req: Request, res: Response): Promise<void> => {
  const parsed = GetLossReportQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "from and to must be dates (YYYY-MM-DD)" });
    return;
  }
  const week = bakuWeek(Date.now());
  const from = parsed.data.from ?? week.from;
  const to = parsed.data.to ?? week.to;
  if (!isRealDay(from) || !isRealDay(to) || from > to) {
    res.status(400).json({ error: "from must be a date on or before to" });
    return;
  }

  const db = storeDb(req);
  const { data, error } = await (db as unknown as LossReportDb).rpc("get_loss_report", { p_from: from, p_to: to });
  if (error) {
    sendDbError(req, res, error);
    return;
  }
  const rows = data ?? [];
  const actorIds = [...new Set(rows.map((r) => r.actor_id).filter((id): id is string => Boolean(id)))];
  const names = new Map<string, string | null>();
  if (actorIds.length > 0) {
    const { data: users, error: uErr } = await db.from("users").select("id, full_name").in("id", actorIds);
    if (uErr) {
      sendDbError(req, res, uErr);
      return;
    }
    for (const u of (users ?? []) as Array<{ id: string; full_name: string | null }>) names.set(u.id, u.full_name);
  }

  res.json({
    from,
    to,
    rows: rows.map((r) => ({
      actor_id: r.actor_id,
      actor_name: r.actor_id ? (names.get(r.actor_id) ?? null) : null,
      kind: r.kind,
      reason: r.reason ?? null,
      units: Number(r.units),
      value: Number(r.value),
    })),
  });
});

export default router;
