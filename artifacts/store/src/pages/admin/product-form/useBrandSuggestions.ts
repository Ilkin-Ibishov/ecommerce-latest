import { useEffect, useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";

export function useBrandSuggestions() {
  const [brandSuggestions, setBrandSuggestions] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await adminFetch(apiUrl("/admin/brands"));
        if (!res?.ok || !active) return;
        const rows = await res.json();
        if (!Array.isArray(rows) || !active) return;
        const names = rows
          .filter((b): b is { name: string; is_active?: boolean } =>
            typeof b === "object" && b !== null && typeof b.name === "string" && b.is_active !== false)
          .map((b) => b.name.trim())
          .filter(Boolean);
        setBrandSuggestions(Array.from(new Set(names)));
      } catch {
        // Non-blocking: free-text brand entry remains usable if brands list fails to load
      }
    })();
    return () => { active = false; };
  }, []);

  return brandSuggestions;
}
