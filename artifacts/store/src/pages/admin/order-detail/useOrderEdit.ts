import { useEffect, useState } from "react";
import type { EditOrderResult } from "@workspace/api-client-react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import type { DeskLine } from "@/components/admin/order-desk/OrderLinesEditor";
import { makeApiError } from "./constants";

export interface EditableOrder {
  id: string;
  customer_name: string;
  customer_phone: string;
  delivery_address: string;
  notes: string | null;
  stock_taken_at_placement?: boolean;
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
  const apiError = makeApiError(t);
  const [name, setName] = useState(order.customer_name);
  const [phone, setPhone] = useState(order.customer_phone);
  const [address, setAddress] = useState(order.delivery_address);
  const [notes, setNotes] = useState(order.notes ?? "");
  const [lines, setLinesState] = useState<DeskLine[]>(() => linesOf(order));
  const [linesDirty, setLinesDirty] = useState(false);
  const [preview, setPreview] = useState<EditOrderResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    setLinesState(linesOf(order));
    setLinesDirty(false);
    setPreview(null);
  }, [order]);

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
      if (!res.ok) {
        setError(apiError(data?.error, t("Admin.Common.error")));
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
    if (busy || !lines.length) return;
    const r = await patch({ items: items(), preview: true });
    if (r) setPreview(r);
  };

  const save = async () => {
    if (busy) return;
    const c = contact();
    if (linesDirty && (!preview || !lines.length)) return;
    if (!linesDirty && !c) return;
    const body: Record<string, unknown> = c ? { contact: c } : {};
    if (linesDirty && preview) Object.assign(body, { items: items(), displayed_total: preview.new_total });
    const r = await patch(body);
    if (!r) return;
    setDone(linesDirty ? t("Admin.OrderDesk.edited") : t("Admin.OrderDesk.contactSaved"));
    onSaved();
  };

  return {
    name, setName, phone, setPhone, address, setAddress, notes, setNotes,
    lines, setLines, linesDirty, preview, busy, error, done, checkTotal, save,
    contactChanged: contact() !== undefined,
  };
}
