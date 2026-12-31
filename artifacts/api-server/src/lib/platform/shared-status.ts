import { getControlPlaneSupabase } from "../control-plane-supabase";
import { getAdminSupabase } from "../supabase";
import { PLATFORM_SCOPE } from "../service-scope";
import { logger } from "../logger";
import { invalidateStoreHostCache } from "../store-host-cache";

/** Control-plane status to shared `stores.status`. `onboarding` maps to nothing: a store is `provisioning` until it is activated. */
export function sharedStatusFor(platformStatus: string): "active" | "suspended" | null {
  if (platformStatus === "active") return "active";
  if (platformStatus === "suspended" || platformStatus === "disabled") return "suspended";
  return null;
}

/**
 * After a lifecycle write, copies the status to the shared store linked by `shared_store_id` (design note §4).
 * Best effort: the runtime status gate stays authoritative, so a failure is logged and the request goes on.
 * Never touches `archived` stores, and does nothing for one-instance rows without a link.
 */
export async function syncSharedStoreStatus(cpStoreId: string, platformStatus: string): Promise<void> {
  const next = sharedStatusFor(platformStatus);
  if (!next) return;
  try {
    const { data } = await (getControlPlaneSupabase() as any).from("stores").select("shared_store_id").eq("id", cpStoreId).maybeSingle();
    if (!data?.shared_store_id) return;
    const { error } = await (getAdminSupabase(PLATFORM_SCOPE) as any)
      .from("stores").update({ status: next }).eq("id", data.shared_store_id).neq("status", "archived");
    if (error) throw error;
    invalidateStoreHostCache(data.shared_store_id);
  } catch (err) {
    logger.error({ err, cpStoreId }, "shared store status sync failed");
  }
}
