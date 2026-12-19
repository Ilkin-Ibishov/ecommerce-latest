import { useEffect, useState } from "react";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";

/**
 * One store setting (GET /admin/settings, owner only), or null while it loads, when it is unset or when the read
 * fails. `enabled` false skips the read, for a screen a seller also opens.
 */
export function useStoreSetting(key: string, enabled = true): string | null {
  const [value, setValue] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    // Promise.resolve: a screen test may stub adminJson with a bare function that returns nothing.
    Promise.resolve()
      .then(() => adminJson<Record<string, string>>(apiUrl("/admin/settings")))
      .then((settings) => { if (!cancelled) setValue(settings?.[key] ?? null); })
      .catch(() => { if (!cancelled) setValue(null); });
    return () => { cancelled = true; };
  }, [key, enabled]);
  return value;
}
