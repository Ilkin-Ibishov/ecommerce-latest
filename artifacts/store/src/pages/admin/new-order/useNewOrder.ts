import { useRef, useState } from "react";
import type { ManualOrderResult } from "@workspace/api-client-react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { deskErrorText } from "../order-detail/constants";
import { linesSubtotal, type DeskLine } from "@/components/admin/order-desk/OrderLinesEditor";
import { useDeliveryOptions } from "@/lib/delivery";
import { isOrderPhoneOk } from "@/lib/order-phone";
import { addressDetailsBody, EMPTY_ADDRESS_DETAILS, type AddressDetails } from "@/lib/address-details";
import type { MapPoint } from "@/lib/maps/map-links";
import { EMPTY_DELIVERY_WINDOW, validateDeliveryWindow, type DeliveryWindowInput } from "@/lib/delivery-time";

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
  const [source, setSource] = useState<ManualSource>("phone");
  const [name, setName] = useState("");
  const [phone, setPhoneState] = useState("");
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const setPhone = (next: string) => {
    setPhoneState(next);
    setPhoneError(null);
  };
  const [address, setAddress] = useState("");
  // #500: building, entrance, floor, apartment and landmark (optional).
  const [details, setDetails] = useState<AddressDetails>(EMPTY_ADDRESS_DETAILS);
  // #505: the pin read from the customer's WhatsApp location link.
  const [pin, setPin] = useState<MapPoint | null>(null);
  const [notes, setNotes] = useState("");
  // #614: optional agreed delivery/pickup window (Asia/Baku day + optional hours).
  const [windowInput, setWindowInput] = useState<DeliveryWindowInput>({ ...EMPTY_DELIVERY_WINDOW });
  // S10: city and delivery method, once the store has methods; the fee then comes from the method.
  const [city, setCityState] = useState("");
  const [methodId, setMethodIdState] = useState("");
  const delivery = useDeliveryOptions(city);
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

  const setCity = (next: string) => {
    setCityState(next);
    setMethodIdState("");
    setServerTotals(null);
  };
  const setMethodId = (next: string) => {
    setMethodIdState(next);
    setServerTotals(null);
  };

  const subtotal = linesSubtotal(lines);
  const method = delivery.hasMethods ? delivery.methods.find((m) => m.id === methodId) ?? null : null;

  const submit = async () => {
    if (saving) return;
    if (!name.trim() || !phone.trim() || !address.trim() || lines.length === 0 || (delivery.hasMethods && !method)) {
      setError(t("Admin.OrderDesk.fillRequired"));
      return;
    }
    if (!isOrderPhoneOk(phone)) {
      setPhoneError(t("Admin.OrderDesk.err_invalid_phone"));
      return;
    }
    const agreedWindow = windowInput.date
      ? { date: windowInput.date, start: windowInput.start || null, end: windowInput.end || null }
      : undefined;
    if (agreedWindow && validateDeliveryWindow(windowInput)) {
      setError(t("DeliveryTime.agreedWindowInvalid"));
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
          address_details: addressDetailsBody(details),
          ...(pin ? { delivery_location: pin } : {}),
          notes: notes.trim() || null,
          items: lines.map((l) => ({ product_id: l.product_id, variant_id: l.variant_id, quantity: l.quantity })),
          displayed_total: serverTotals?.subtotal ?? subtotal,
          ...(serverTotals ? { displayed_delivery_fee: serverTotals.delivery_fee } : {}),
          ...(method ? { city, delivery_method_id: method.id } : {}),
          ...(agreedWindow ? { delivery_window: agreedWindow } : {}),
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
      if (body?.error === "invalid_phone") {
        setPhoneError(t("Admin.OrderDesk.err_invalid_phone"));
        return;
      }
      if (!res.ok) {
        setError(deskErrorText(t, body));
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
    source, setSource, name, setName, phone, setPhone, phoneError, address, setAddress, details, setDetails, pin, setPin, notes, setNotes,
    city, setCity, methodId, setMethodId, delivery, method, windowInput, setWindowInput,
    lines, setLines, subtotal, serverTotals, saving, error, submit,
  };
}
