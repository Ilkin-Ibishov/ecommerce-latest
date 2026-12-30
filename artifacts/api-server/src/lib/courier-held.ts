import type { StoreDb } from "./store-db";

/** What each courier still holds for delivered orders, in one database call (?held=1 and GET /admin/today). */
export async function loadCourierHeld(admin: StoreDb, userId: string) {
  const { data, error } = await admin.rpc("courier_held_summary", { p_session_user: userId });
  return { data: { held: data ?? [] }, error };
}
