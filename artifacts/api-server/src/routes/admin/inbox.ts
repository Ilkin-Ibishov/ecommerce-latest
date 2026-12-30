import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { MarkInboxSeenBody } from "@workspace/api-zod";
import { requireTeam, guard, can } from "../../middlewares/requireTeam";
import { logger } from "../../lib/logger";
import {
  itemsFor,
  countResponseSchema,
  inboxResponseSchema,
} from "../../lib/inbox";
import { fetchNeedsYouCounts, fetchAdminEvents } from "../../lib/inbox-queries";
import { reportRequestError } from "../../lib/observability";

const router = Router();

function parseOutput<T>(req: Request, res: Response, schema: z.ZodType<T>, data: unknown, label: string): T | null {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    (req.log || logger).error({ issues: parsed.error.issues }, `Failed to parse ${label}`);
    reportRequestError(req, parsed.error, `Failed to parse ${label}`);
    res.status(500).json({ error: "Failed to parse inbox data" });
    return null;
  }
  return parsed.data;
}

export const seenBody = MarkInboxSeenBody.extend({ seen_through: z.string().datetime({ offset: true }).optional() });

function loadFailed(req: Request, res: Response, err: unknown): void {
  (req.log || logger).error({ err }, "Failed to load inbox");
  reportRequestError(req, err, "Failed to load inbox");
  res.status(500).json({ error: "Failed to load inbox" });
}

router.get("/admin/inbox/count", requireTeam, guard("GET /admin/inbox/count"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  // #538 §10.3: needs_you items by permission; the events feed is the owner's only (v1).
  const owner = req.userRole === "admin";
  try {
    const keys = itemsFor((p) => can(req, p));
    const counts = await fetchNeedsYouCounts(admin, keys);
    let total = keys.reduce((sum, key) => sum + counts[key], 0);

    if (owner) {
      const { events } = await fetchAdminEvents(admin, req.user!.id, { unreadOnly: true });
      total += events.filter((e) => e.unread).length;
    }

    const needs_you = keys.map((key) => ({ key, count: counts[key] }));
    const parsed = parseOutput(req, res, countResponseSchema, { count: total, needs_you }, "inbox count");
    if (!parsed) return;
    res.json(parsed);
  } catch (err) {
    loadFailed(req, res, err);
  }
});

router.get("/admin/inbox", requireTeam, guard("GET /admin/inbox"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const owner = req.userRole === "admin";
  const rawPage = Number(req.query.page);
  const rawLimit = Number(req.query.limit);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(100, Math.floor(rawLimit)) : 20;

  try {
    const keys = itemsFor((p) => can(req, p));
    const counts = await fetchNeedsYouCounts(admin, keys);
    const needs_you = keys.map((key) => ({ key, count: counts[key] }));

    if (owner) {
      const { events: allEvents, seenAt } = await fetchAdminEvents(admin, req.user!.id);
      const events_total = allEvents.length;
      const offset = (page - 1) * limit;
      const events = allEvents.slice(offset, offset + limit);
      const latest_event_time = allEvents[0]?.time ?? null;
      const parsed = parseOutput(
        req,
        res,
        inboxResponseSchema,
        {
          needs_you,
          events,
          seen_at: seenAt,
          events_total,
          events_page: page,
          events_limit: limit,
          latest_event_time,
        },
        "admin inbox"
      );
      if (!parsed) return;
      res.json(parsed);
      return;
    }

    const { data: markerRow, error } = await admin.from("admin_inbox_seen").select("seen_at").eq("user_id", req.user!.id).maybeSingle();
    if (error) throw new Error(error.message);
    const parsed = parseOutput(
      req,
      res,
      inboxResponseSchema,
      {
        needs_you,
        events: null,
        seen_at: markerRow?.seen_at ?? null,
        events_total: null,
        events_page: page,
        events_limit: limit,
        latest_event_time: null,
      },
      "staff inbox"
    );
    if (!parsed) return;
    res.json(parsed);
  } catch (err) {
    loadFailed(req, res, err);
  }
});

router.post("/admin/inbox/seen", requireTeam, guard("POST /admin/inbox/seen"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const body = seenBody.safeParse(req.body ?? {});
  if (!body.success) {
    res.status(400).json({ error: "Invalid seen_through" });
    return;
  }
  // The client sends the time of the newest event it showed; a time in the future is ignored.
  const now = new Date();
  const through = body.data.seen_through;
  const seenAt = through && new Date(through).getTime() <= now.getTime() ? through : now.toISOString();
  const { error } = await admin.from("admin_inbox_seen").upsert({
    user_id: req.user!.id,
    seen_at: seenAt,
  });
  if (error) {
    loadFailed(req, res, error);
    return;
  }
  res.status(204).end();
});

export default router;
