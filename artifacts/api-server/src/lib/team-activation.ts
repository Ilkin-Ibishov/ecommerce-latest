import type { StoreDb } from "./store-db";
import { lastSignInAt, usersWithPassword } from "./auth-security";

/**
 * #536 (docs/design-notes/rbac-v1.md §6.5, §13.3, S23, S37): what the owner sees about each team member's account:
 * whether a password is set, the last sign-in, and the last invite's result. The password and sign-in tables are
 * server-only and read in lib/auth-security.ts with an explicit store filter.
 */
export interface TeamActivation {
  has_password: boolean;
  last_sign_in_at: string | null;
  invite_status: "sent" | "failed" | null;
  invite_error: string | null;
}

export async function loadTeamActivation(
  db: StoreDb,
  userIds: readonly string[],
): Promise<{ byUser: Map<string, TeamActivation>; error: unknown }> {
  const byUser = new Map<string, TeamActivation>();
  if (userIds.length === 0) return { byUser, error: null };
  const ids = [...userIds];
  try {
    // A team has a handful of members, so one short index scan each is cheaper than a store-wide scan.
    const [withPassword, invites, ...signIns] = await Promise.all([
      usersWithPassword(db.storeId, ids),
      db.from("staff_invites").select("user_id, last_status, last_error").in("user_id", ids),
      ...ids.map((id) => lastSignInAt(db.storeId, id)),
    ]);
    if (invites.error) return { byUser, error: invites.error };
    const inviteOf = new Map(
      ((invites.data ?? []) as Array<{ user_id: string; last_status: string; last_error: string | null }>).map(
        (r) => [r.user_id, r],
      ),
    );
    ids.forEach((id, i) => {
      const invite = inviteOf.get(id);
      byUser.set(id, {
        has_password: withPassword.has(id),
        last_sign_in_at: signIns[i] ?? null,
        invite_status: invite ? (invite.last_status === "sent" ? "sent" : "failed") : null,
        invite_error: invite?.last_error ?? null,
      });
    });
    return { byUser, error: null };
  } catch (err) {
    return { byUser, error: err };
  }
}
