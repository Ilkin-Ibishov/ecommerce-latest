/** Control-plane side of a purge: delete the store's CP records and mark its offboarding row as purged (R16.6, R16.7). */
import type { getControlPlaneSupabase } from "../control-plane-supabase";

type Cp = ReturnType<typeof getControlPlaneSupabase>;

/** Returns the error of the final marking step, or null. Children are deleted first to avoid FK violations. */
export async function markStorePurged(cp: Cp, storeId: string, now: Date): Promise<unknown> {
  await cp.from("platform_notification_reads").delete().eq("store_id", storeId);
  await cp.from("platform_notification_targets").delete().eq("store_id", storeId);
  await cp.from("grace_periods").delete().eq("store_id", storeId);
  await cp.from("invoices").delete().eq("store_id", storeId);
  await cp.from("store_metrics_cache").delete().eq("store_id", storeId);
  const { error } = await cp
    .from("store_offboarding")
    .update({
      purged: true,
      purged_at: now.toISOString(),
      teardown_recorded: true,
      teardown_at: now.toISOString(),
    })
    .eq("store_id", storeId);
  return error ?? null;
}
