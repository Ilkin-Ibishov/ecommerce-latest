import { useCallback, useEffect, useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { createClient } from "@/lib/supabase/client";
import { selectOrderAddressChanges } from "@/lib/queries/admin-reads";
import { ADDRESS_DETAIL_KEYS, type AddressDetails } from "@/lib/address-details";
import { orderPoint, type MapPoint } from "@/lib/maps/map-links";

export interface AddressChangeRow {
  id: string;
  kind: "staff" | "owner" | "courier";
  reason: string | null;
  old_value: { delivery_address?: string | null } | null;
  new_value: { delivery_address?: string | null; address_source?: string | null } | null;
  changed_at: string;
}

export type AddressChangeError = "address_change_owner_only" | "reason_required" | "order_finished" | "failed" | null;

type OrderRow = Record<string, unknown> & { id: string; delivery_address?: string | null };

/** #504: the address-change form's state, its save and the order's change history. */
export function useOrderAddressChange(order: OrderRow, onSaved: () => void) {
  const [address, setAddress] = useState("");
  const [details, setDetails] = useState<AddressDetails>({ building: "", entrance: "", floor: "", apartment: "", landmark: "" });
  const [pin, setPin] = useState<MapPoint | null>(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<AddressChangeError>(null);
  const [history, setHistory] = useState<AddressChangeRow[]>([]);

  const original = {
    address: String(order.delivery_address ?? ""),
    details: Object.fromEntries(ADDRESS_DETAIL_KEYS.map((k) => [k, String(order[k] ?? "")])) as AddressDetails,
    pin: orderPoint(order as { delivery_lat?: number | null; delivery_lng?: number | null }),
  };
  const reset = useCallback(() => {
    setAddress(String(order.delivery_address ?? ""));
    setDetails(Object.fromEntries(ADDRESS_DETAIL_KEYS.map((k) => [k, String(order[k] ?? "")])) as AddressDetails);
    setPin(orderPoint(order as { delivery_lat?: number | null; delivery_lng?: number | null }));
    setReason("");
    setError(null);
  }, [order]);

  // A new text address is a new place: the old details and pin do not come with it (as the database also does).
  const changeAddress = (next: string) => {
    const wasOriginal = address.trim() === original.address.trim();
    setAddress(next);
    if (wasOriginal && next.trim() !== original.address.trim()) {
      setDetails({ building: "", entrance: "", floor: "", apartment: "", landmark: "" });
      setPin(null);
    }
  };

  // Only what changed is sent; a new text sends the details and pin entered for it.
  const textChanged = address.trim() !== original.address.trim();
  const pinChanged = (pin?.lat ?? null) !== (original.pin?.lat ?? null) || (pin?.lng ?? null) !== (original.pin?.lng ?? null);
  const changedDetails = ADDRESS_DETAIL_KEYS.filter((k) => (textChanged ? details[k].trim() !== "" : details[k].trim() !== original.details[k].trim()));
  const dirty = textChanged || pinChanged || changedDetails.length > 0;

  // The history is extra: if it can't load, the panel still works without it.
  const loadHistory = useCallback(async () => {
    try {
      const { data } = await selectOrderAddressChanges(createClient(), order.id);
      setHistory((data ?? []) as unknown as AddressChangeRow[]);
    } catch {
      setHistory([]);
    }
  }, [order.id]);

  useEffect(() => { reset(); void loadHistory(); }, [reset, loadHistory]);

  const save = async (): Promise<boolean> => {
    if (!address.trim() || !dirty) return false;
    setSaving(true);
    setError(null);
    const body = {
      address: {
        ...(textChanged ? { delivery_address: address.trim() } : {}),
        ...Object.fromEntries(changedDetails.map((k) => [k, details[k].trim() || null])),
        ...((textChanged ? pin !== null : pinChanged) ? { lat: pin?.lat ?? null, lng: pin?.lng ?? null } : {}),
      },
      ...(reason.trim() ? { reason: reason.trim() } : {}),
    };
    try {
      const res = await adminFetch(apiUrl(`/admin/orders/${order.id}/address`), { method: "PATCH", body: JSON.stringify(body) });
      if (!res.ok) {
        const err = ((await res.json().catch(() => ({}))) as { error?: string }).error;
        setError(err === "address_change_owner_only" || err === "reason_required" || err === "order_finished" ? err : "failed");
        return false;
      }
      onSaved();
      await loadHistory();
      return true;
    } catch {
      setError("failed");
      return false;
    } finally {
      setSaving(false);
    }
  };

  return { address, setAddress: changeAddress, dirty, details, setDetails, pin, setPin, reason, setReason, saving, error, history, save, reset };
}
