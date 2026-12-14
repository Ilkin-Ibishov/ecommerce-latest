import { useRef, useState } from "react";
import type { ManualOrderResult } from "@workspace/api-client-react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { makeApiError } from "../order-detail/constants";
import { linesSubtotal, type DeskLine } from "@/components/admin/order-desk/OrderLinesEditor";

export type ManualSource = "phone" | "whatsapp";

/** The server's figures after it answered total_changed: staff tell the customer these, then save again. */
export interface ServerTotals {
  subtotal: number;
  delivery_fee: number | null;
  total: number;
}

/**
 * State and save for the manual order form (S9, POST /admin/orders/manual). One Idempotency-Key per
 * order on this page, so a retry after a timeout cannot place the order twice.
 */
export function useNewOrder(onCreated: (result: ManualOrderResult) => void) {
  const { t } = useI18n();
  const apiError = makeApiError(t);
  const [source, setSource] = useState<ManualSource>("phone");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLinesState] = useState<DeskLine[]>([]);
  const [serverTotals, setServerTotals] = useState<ServerTotals | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const attemptKey = useRef(crypto.randomUUID());

  // A changed basket makes the server's figures stale: the next save checks them again.
  const setLines = (next: DeskLine[]) => {
    setLinesState(next);
    setServerTotals(null);
  };

  const subtotal = linesSubtotal(lines);

  const submit = async () => {
    if (saving) return;
    if (!name.trim() || !phone.trim() || !address.trim() || lines.length === 0) {
      setError(t("Admin.OrderDesk.fillRequired"));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await adminFetch(apiUrl("/admin/orders/manual"), {
        method: "POST",
        headers: { "Idempotency-Key": attemptKey.current },
        body: JSON.stringify({
          source,
          customer_name: name.trim(),
          customer_phone: phone.trim(),
          delivery_address: address.trim(),
          notes: notes.trim() || null,
          items: lines.map((l) => ({ product_id: l.product_id, variant_id: l.variant_id, quantity: l.quantity })),
          displayed_total: serverTotals?.subtotal ?? subtotal,
          ...(serverTotals ? { displayed_delivery_fee: serverTotals.delivery_fee } : {}),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 409 && body?.error === "total_changed") {
        setServerTotals({
          subtotal: Number(body.subtotal),
          delivery_fee: body.delivery_fee === null || body.delivery_fee === undefined ? null : Number(body.delivery_fee),
          total: Number(body.total),
        });
        return;
      }
      if (!res.ok) {
        setError(apiError(body?.error, t("Admin.Common.error")));
        return;
      }
      onCreated(body as ManualOrderResult);
    } catch {
      setError(t("Admin.Common.networkError"));
    } finally {
      setSaving(false);
    }
  };

  return {
    source, setSource, name, setName, phone, setPhone, address, setAddress, notes, setNotes,
    lines, setLines, subtotal, serverTotals, saving, error, submit,
  };
}
