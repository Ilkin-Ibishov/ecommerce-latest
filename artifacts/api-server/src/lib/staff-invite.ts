import type { Request } from "express";
import type { StoreDb } from "./store-db";
import { storeAdminUrl } from "./request-store";
import { sendWhatsAppStaffInvite } from "./whatsapp";

/**
 * #536 (docs/design-notes/rbac-v1.md §12.2 A2/A5, S10, S14, S36): the WhatsApp invite a new seller or courier gets.
 * One `staff_invites` row per member keeps the last result and the count on the Baku business day. A failed send
 * never fails the add: the row says `failed` with a short reason, and the owner sees it in the team list.
 */
export const INVITE_MIN_GAP_S = 10 * 60;
export const INVITE_DAILY_CAP = 5;

export interface InviteRow {
  last_sent_at: string | null;
  last_status: string;
  last_error: string | null;
  sent_on: string;
  sent_count: number;
}

export type InviteOutcome =
  | { status: "sent" }
  | { status: "failed"; error: string }
  | { status: "rate_limited"; retryAfterS: number };

/** The Asia/Baku calendar date (UTC+4, no daylight saving) of `now`, as YYYY-MM-DD. */
export function bakuDate(now: Date): string {
  return new Date(now.getTime() + 4 * 3600_000).toISOString().slice(0, 10);
}

/** Seconds until the next invite may go out under S14, or 0 when one may go now. */
export function inviteRetryAfter(row: InviteRow | null, now: Date): number {
  if (!row) return 0;
  const today = bakuDate(now);
  if (row.sent_on === today && row.sent_count >= INVITE_DAILY_CAP) {
    const nextDay = Date.parse(`${today}T00:00:00+04:00`) + 24 * 3600_000;
    return Math.max(1, Math.ceil((nextDay - now.getTime()) / 1000));
  }
  if (row.last_sent_at) {
    const wait = INVITE_MIN_GAP_S - Math.floor((now.getTime() - Date.parse(row.last_sent_at)) / 1000);
    if (wait > 0) return wait;
  }
  return 0;
}

/** Keeps a provider's error short and free of anything but a code-like reason (the column holds 200 characters). */
export function inviteErrorReason(error: string | undefined): string {
  const e = (error ?? "").trim();
  if (e === "messaging_unavailable") return e;
  return e ? `send_failed: ${e}`.slice(0, 200) : "send_failed";
}

export async function readInvite(db: StoreDb, userId: string): Promise<{ row: InviteRow | null; error: unknown }> {
  const { data, error } = await db
    .from("staff_invites")
    .select("last_sent_at, last_status, last_error, sent_on, sent_count")
    .eq("user_id", userId)
    .maybeSingle();
  return { row: (data as InviteRow | null) ?? null, error };
}

/**
 * Sends one invite and records the result. With `enforceLimits` (resend) the S14 limits apply first and nothing
 * is sent while they hold. The add flow sends without the limits: it is the member's first invite.
 * Throws only when the invite row cannot be read or written; a failed send is an outcome, not an error.
 */
export async function sendStaffInvite(
  req: Request,
  db: StoreDb,
  member: { id: string; phone: string },
  opts: { enforceLimits: boolean; now?: Date },
): Promise<InviteOutcome> {
  const now = opts.now ?? new Date();
  const { row, error: readErr } = await readInvite(db, member.id);
  if (readErr) throw readErr;
  if (opts.enforceLimits) {
    const retryAfterS = inviteRetryAfter(row, now);
    if (retryAfterS > 0) return { status: "rate_limited", retryAfterS };
  }

  const adminUrl = await storeAdminUrl(req, db.storeId);
  const sent = await sendWhatsAppStaffInvite(db.storeId, member.phone, adminUrl);
  const today = bakuDate(now);
  const sameDay = row?.sent_on === today;
  const { error: writeErr } = await db.from("staff_invites").upsert(
    {
      user_id: member.id,
      last_sent_at: now.toISOString(),
      last_status: sent.ok ? "sent" : "failed",
      last_error: sent.ok ? null : inviteErrorReason(sent.error),
      sent_on: today,
      sent_count: (sameDay ? row!.sent_count : 0) + 1,
    },
    { onConflict: "store_id,user_id" },
  );
  if (writeErr) throw writeErr;
  if (!sent.ok) req.log.warn({ user_id: member.id, reason: inviteErrorReason(sent.error) }, "staff invite not sent");
  return sent.ok ? { status: "sent" } : { status: "failed", error: inviteErrorReason(sent.error) };
}
