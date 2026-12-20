import { useEffect, useState } from "react";
import type { EditOrderResult } from "@workspace/api-client-react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import type { DeskLine } from "@/components/admin/order-desk/OrderLinesEditor";
import { deskErrorText } from "./constants";
import { useDeliveryOptions } from "@/lib/delivery";
import { isOrderPhoneOk } from "@/lib/order-phone";

export interface EditableOrder {
  id: string;
  customer_name: string;
  customer_phone: string;
  delivery_address: string;
  notes: string | null;
  stock_taken_at_placement?: boolean;
  city?: string | null;
  delivery_method_id?: string | null;
  delivery_method_name?: string | null;
  order_items?: Array<{
    id: string;
    product_title_snapshot: string;
    variant_title_snapshot: string | null;
    sku_snapshot: string | null;
    product_price_snapshot: number;
    quantity: number;
    variant_id: string | null;
  }>;
}

function linesOf(order: EditableOrder): DeskLine[] {
  return (order.order_items ?? []).map((it) => ({
    key: it.id,
    item_id: it.id,
    variant_id: it.variant_id ?? undefined,
    title: it.product_title_snapshot,
    detail: [it.variant_title_snapshot, it.sku_snapshot].filter(Boolean).join(" · "),
    price: Number(it.product_price_snapshot),
    quantity: Number(it.quantity),
  }));
}

/**
 * S9 edit before dispatch (PATCH /admin/orders/:id). Contact alone saves at once; changed lines need a
 * preview first and the save sends the total staff saw, so a price that moved in between is caught (409).
 */
export function useOrderEdit(order: EditableOrder, onSaved: () => void) {
  const { t } = useI18n();
  const [name, setName] = useState(order.customer_name);
  const [phone, setPhoneState] = useState(order.customer_phone);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const setPhone = (next: string) => {
    setPhoneState(next);
    setPhoneError(null);
  };
  const [address, setAddress] = useState(order.delivery_address);
  const [notes, setNotes] = useState(order.notes ?? "");
  const [lines, setLinesState] = useState<DeskLine[]>(() => linesOf(order));
  const [linesDirty, setLinesDirty] = useState(false);
  // S10: city and delivery method; a change reprices the fee from the method, so it needs a total check like lines.
  const [city, setCityState] = useState(order.city ?? "");
  const [methodId, setMethodIdState] = useState(order.delivery_method_id ?? "");
  const delivery = useDeliveryOptions(city);
  const [preview, setPreview] = useState<EditOrderResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    setLinesState(linesOf(order));
    setLinesDirty(false);
    setCityState(order.city ?? "");
    setMethodIdState(order.delivery_method_id ?? "");
    setPreview(null);
  }, [order]);

  const deliveryDirty = city !== (order.city ?? "") || methodId !== (order.delivery_method_id ?? "");
  const moneyDirty = linesDirty || deliveryDirty;
  const setCity = (next: string) => {
    setCityState(next);
    setMethodIdState("");
    setPreview(null);
    setDone(null);
  };
  const setMethodId = (next: string) => {
    setMethodIdState(next);
    setPreview(null);
    setDone(null);
  };
  const deliveryBody = () => (deliveryDirty && city && methodId ? { city, delivery_method_id: methodId } : {});

  const setLines = (next: DeskLine[]) => {
    setLinesState(next);
    setLinesDirty(true);
    setPreview(null);
    setDone(null);
  };

  const contact = () => {
    const c: Record<string, string | null> = {};
    if (name.trim() !== order.customer_name) c.customer_name = name.trim();
    if (phone.trim() !== order.customer_phone) c.customer_phone = phone.trim();
    if (address.trim() !== order.delivery_address) c.delivery_address = address.trim();
    if (notes.trim() !== (order.notes ?? "")) c.notes = notes.trim() || null;
    return Object.keys(c).length ? c : undefined;
  };

  const items = () =>
    lines.map((l) => (l.item_id ? { item_id: l.item_id, quantity: l.quantity } : { product_id: l.product_id, variant_id: l.variant_id, quantity: l.quantity }));

  const patch = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const res = await adminFetch(apiUrl(`/admin/orders/${order.id}`), { method: "PATCH", body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && data?.error === "total_changed") {
        setPreview(data as EditOrderResult);
        setError(t("Admin.OrderDesk.err_total_changed"));
        return null;
      }
      if (data?.error === "invalid_phone") {
        setPhoneError(t("Admin.OrderDesk.err_invalid_phone"));
        return null;
      }
      if (!res.ok) {
        setError(deskErrorText(t, data));
        return null;
      }
      return data as EditOrderResult;
    } catch {
      setError(t("Admin.Common.networkError"));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const checkTotal = async () => {
    if (busy || !lines.length || (deliveryDirty && (!city || !methodId))) return;
    const r = await patch({ ...(linesDirty ? { items: items() } : {}), ...deliveryBody(), preview: true });
    if (r) setPreview(r);
  };

  /** extra: #499's packing fields (reason, stock reason, the customer's yes) for a change at packing. */
  const save = async (extra?: Record<string, unknown>) => {
    if (busy) return;
    const c = contact();
    // Only a phone that was changed is checked: an old order with a bad phone still saves its other edits.
    if (c?.customer_phone && !isOrderPhoneOk(c.customer_phone)) {
      setPhoneError(t("Admin.OrderDesk.err_invalid_phone"));
      return;
    }
    if (moneyDirty && (!preview || !lines.length)) return;
    if (!moneyDirty && !c) return;
    const body: Record<string, unknown> = c ? { contact: c } : {};
    if (moneyDirty && preview) {
      Object.assign(body, { ...(linesDirty ? { items: items() } : {}), ...deliveryBody(), displayed_total: preview.new_total });
    }
    const r = await patch(extra ? { ...body, ...extra } : body);
    if (!r) return;
    setDone(moneyDirty ? t("Admin.OrderDesk.edited") : t("Admin.OrderDesk.contactSaved"));
    onSaved();
  };

  return {
    name, setName, phone, setPhone, phoneError, address, setAddress, notes, setNotes,
    lines, setLines, linesDirty, moneyDirty, city, setCity, methodId, setMethodId, delivery, preview, busy, error, done, checkTotal, save,
    contactChanged: contact() !== undefined,
  };
}
