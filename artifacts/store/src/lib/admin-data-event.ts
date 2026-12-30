import type { QueryClient } from "@tanstack/react-query";

/** Sent after an admin write (failed ones too): cached reads are then out of date. */
export const ADMIN_DATA_CHANGED_EVENT = "admin-data-changed";

/** Refreshes cached admin and shop-window reads after each admin write. Returns the unsubscribe. */
export function refreshCachesOnAdminWrite(client: QueryClient | undefined): () => void {
  const onWrite = () => {
    void client?.invalidateQueries({ queryKey: ["admin"] });
    void client?.invalidateQueries({ queryKey: ["storefront"] });
  };
  window.addEventListener(ADMIN_DATA_CHANGED_EVENT, onWrite);
  return () => window.removeEventListener(ADMIN_DATA_CHANGED_EVENT, onWrite);
}
