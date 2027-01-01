import { useCallback, useEffect, useState } from "react";
import { apiUrl } from "@/lib/api";
import { userFetch } from "@/lib/user-fetch";
import type { AddressDetailKey } from "@/lib/address-details";

// #501 (docs/archive/design-notes/delivery-v2-phase-2.md §2): the signed-in customer's saved addresses (GET /profile/addresses).
export type SavedAddress = {
  id: string;
  label: string | null;
  city: string | null;
  address_line: string;
  is_default: boolean;
  last_used_at: string;
  /** #502: the saved map pin, both or neither. */
  lat?: number | null;
  lng?: number | null;
} & Record<AddressDetailKey, string | null>;

export type SavedAddressInput = Partial<Record<AddressDetailKey, string | null>> & {
  label?: string | null;
  city?: string | null;
  address_line: string;
  is_default?: boolean;
};

export type AddressBookError = "limit" | "failed" | null;

export function useAddressBook(enabled: boolean) {
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const refresh = useCallback(async () => {
    if (!enabled) { setAddresses([]); setLoading(false); setLoadedOnce(false); return; }
    setLoading(true);
    try {
      const res = await userFetch(apiUrl("/profile/addresses"));
      if (!res.ok) throw new Error(String(res.status));
      setAddresses(await res.json());
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
      setLoadedOnce(true);
    }
  }, [enabled]);

  useEffect(() => { void refresh(); }, [refresh]);

  /** Every write answers the new list; a refusal says why (the 10-address limit or anything else). */
  const write = useCallback(async (path: string, init: RequestInit): Promise<AddressBookError> => {
    try {
      const res = await userFetch(apiUrl(path), { ...init, headers: { "Content-Type": "application/json" } });
      const body = await res.json().catch(() => null);
      if (!res.ok) return body?.error === "address_limit" ? "limit" : "failed";
      if (Array.isArray(body)) setAddresses(body);
      return null;
    } catch {
      return "failed";
    }
  }, []);

  const save = (id: string | null, input: SavedAddressInput) =>
    write(id ? `/profile/addresses/${id}` : "/profile/addresses", { method: id ? "PATCH" : "POST", body: JSON.stringify(input) });
  const remove = (id: string) => write(`/profile/addresses/${id}`, { method: "DELETE" });
  const makeDefault = (id: string) => write(`/profile/addresses/${id}/default`, { method: "POST" });

  return { addresses, loading, loadedOnce, loadFailed, refresh, save, remove, makeDefault };
}
