import { useRef, useState } from "react";
import type { ManualOrderResult } from "@workspace/api-client-react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { deskErrorText } from "../order-detail/constants";
import { linesSubtotal, type DeskLine } from "@/components/admin/order-desk/OrderLinesEditor";
import { useOrderDelivery } from "@/components/delivery/useOrderDelivery";
import type { DeliveryWay } from "@/components/delivery/DeliveryKindPicker";
import { isOrderPhoneOk } from "@/lib/order-phone";
import { addressDetailsBody, EMPTY_ADDRESS_DETAILS, type AddressDetails } from "@/lib/address-details";
import type { MapPoint } from "@/lib/maps/map-links";
import { EMPTY_DELIVERY_WINDOW, validateDeliveryWindow, type DeliveryTimeAnswer, type DeliveryWindowInput } from "@/lib/delivery-time";

export type ManualSource = "instagram" | "whatsapp" | "phone" | "other";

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
  // #930: an earlier customer picked in the search fills both fields at once.
  const pickCustomer = (customer: { name: string; phone: string }) => {
    setName(customer.name);
    setPhone(customer.phone);
  };
  const [address, setAddress] = useState("");
  // #500: building, entrance, floor, apartment and landmark (optional).
  const [details, setDetails] = useState<AddressDetails>(EMPTY_ADDRESS_DETAILS);
  // #505: the pin read from the customer's WhatsApp location link.
  const [pin, setPin] = useState<MapPoint | null>(null);
  const [notes, setNotes] = useState("");
  // #614: optional agreed window (Asia/Baku day + optional hours). On a store with methods its day is the time answer's
  // (#508), so only the hours are typed here.
  const [windowInput, setWindowInput] = useState<DeliveryWindowInput>({ ...EMPTY_DELIVERY_WINDOW });
  // S10, #508: pickup or delivery, city, method and when, asked as at checkout; the fee then comes from the method.
  const delivery = useOrderDelivery();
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

  // Another way, city or method can change the fee: the next save checks the figures again.
  const setWay = (next: DeliveryWay) => {
    delivery.setWay(next);
    setServerTotals(null);
  };
  const setCity = (next: string) => {
    delivery.setCity(next);
    delivery.setMethodId("");
    setServerTotals(null);
  };
  const setMethodId = (next: string) => {
    delivery.setMethodId(next);
    setServerTotals(null);
  };
  const setTime = (next: DeliveryTimeAnswer) => {
    delivery.setTime(next);
    if (next.date !== delivery.time.date || next.choice !== "date") setWindowInput({ ...EMPTY_DELIVERY_WINDOW });
  };

  const subtotal = linesSubtotal(lines);
  const hasMethods = delivery.options.hasMethods;

  const submit = async () => {
    if (saving) return;
    if (!name.trim() || !phone.trim() || (delivery.asksAddress && !address.trim()) || lines.length === 0) {
      setError(t("Admin.OrderDesk.fillRequired"));
      return;
    }
    const missing = Object.values(delivery.missing())[0];
    if (missing) {
      setError(t(missing));
      return;
    }
    if (!isOrderPhoneOk(phone)) {
      setPhoneError(t("Admin.OrderDesk.err_invalid_phone"));
      return;
    }
    const agreed = agreedWindowOf(windowInput, hasMethods ? delivery.time : null);
    const agreedWindow = agreed ? { date: agreed.date, start: agreed.start || null, end: agreed.end || null } : undefined;
    if (agreed && validateDeliveryWindow(agreed)) {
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
          // #508: a pickup takes no address; the API writes the method's name in its place.
          ...(delivery.asksAddress
            ? { delivery_address: address.trim(), address_details: addressDetailsBody(details), ...(pin ? { delivery_location: pin } : {}) }
            : {}),
          notes: notes.trim() || null,
          items: lines.map((l) => ({ product_id: l.product_id, variant_id: l.variant_id, quantity: l.quantity })),
          displayed_total: serverTotals?.subtotal ?? subtotal,
          ...(serverTotals ? { displayed_delivery_fee: serverTotals.delivery_fee } : {}),
          ...delivery.body(),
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
        // #508: a refused day, hours or method is cleared so staff choose it again, as at checkout.
        const deliveryProblem = delivery.refusal(body?.error);
        setError(deliveryProblem ? t(deliveryProblem) : deskErrorText(t, body));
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
    source, setSource, name, setName, phone, setPhone, pickCustomer, phoneError, address, setAddress, details, setDetails, pin, setPin, notes, setNotes,
    delivery, setWay, setCity, setMethodId, setTime, method: delivery.method, windowInput, setWindowInput,
    lines, setLines, subtotal, serverTotals, saving, error, submit,
  };
}

/**
 * The agreed window to save with the order, or null. A store without methods types a day and hours (#614); on one with
 * methods the day comes from the time answer, and the window is sent only when hours were typed for that day (#508).
 */
export function agreedWindowOf(input: DeliveryWindowInput, time: DeliveryTimeAnswer | null): DeliveryWindowInput | null {
  if (!time) return input.date ? input : null;
  if (time.choice !== "date" || !time.date || (!input.start && !input.end)) return null;
  return { ...input, date: time.date };
}
