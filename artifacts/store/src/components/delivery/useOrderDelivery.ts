import { useEffect, useMemo, useState } from "react";
import { useDeliveryOptions, type DeliveryOptions, type PublicDeliveryMethod } from "@/lib/delivery";
import { deliveryTimeBody, needsSlot, NO_DELIVERY_TIME, slotsOfDay, useDeliveryDays, type DeliveryDays, type DeliveryTimeAnswer } from "@/lib/delivery-time";
import type { DeliveryWay } from "@/components/delivery/DeliveryKindPicker";
import type { MessageKey } from "@/lib/i18n/messages/schema";

const reaches = (m: PublicDeliveryMethod, city: string) => m.reach_all || m.cities.includes(city);

/** The server refused the day: it passed, or the cutoff did, while the page was open. */
const DAY_REFUSED = new Set(["delivery_date_unavailable", "delivery_date_too_far"]);

/** The answers this hook keeps; checkout restores them from its draft (#588). */
export interface OrderDeliveryAnswers {
  way: DeliveryWay | "";
  city: string;
  methodId: string;
  time: DeliveryTimeAnswer;
}

export const NO_ORDER_DELIVERY: OrderDeliveryAnswers = { way: "", city: "", methodId: "", time: NO_DELIVERY_TIME };

/**
 * How and when the customer gets the order (#508): pickup or delivery, the city and method, and the time. A store that
 * offers only one of the two ways is not asked for it, and one with no method at all keeps its old fee rule and is
 * asked for nothing here. Checkout and the phone-order form ask the same questions with it, so both follow one rule.
 */
export function useOrderDelivery(draft: OrderDeliveryAnswers = NO_ORDER_DELIVERY) {
  const all = useDeliveryOptions("");
  const [chosenWay, setWay] = useState<DeliveryWay | "">(draft.way);
  const [city, setCity] = useState(draft.city);
  const [methodId, setMethodId] = useState(draft.methodId);
  const [time, setTime] = useState<DeliveryTimeAnswer>(draft.time);

  const hasPickup = all.methods.some((m) => m.is_pickup);
  const hasDelivery = all.methods.some((m) => !m.is_pickup);
  const asksWay = all.hasMethods && hasPickup && hasDelivery;
  const way: DeliveryWay | "" = !all.hasMethods || !hasPickup ? "delivery" : hasDelivery ? chosenWay : "pickup";

  const options: DeliveryOptions = useMemo(() => ({
    ...all,
    methods: all.methods.filter((m) => (way === "pickup" ? m.is_pickup : !m.is_pickup && (!city || reaches(m, city)))),
  }), [all, way, city]);
  // One pickup method is the pickup: there is nothing to choose from.
  const onlyPickup = way === "pickup" && options.methods.length === 1 ? options.methods[0]! : null;
  const method = !all.hasMethods || way === "" ? null
    : onlyPickup ?? (way === "delivery" && !city ? null : options.methods.find((m) => m.id === methodId) ?? null);

  const days: DeliveryDays = useDeliveryDays(method?.id ?? "");
  // A day that this method does not offer (any more) is not kept, nor hours that the day does not offer free (#617).
  useEffect(() => {
    if (!days.days || !time.date) return;
    if (!days.days.includes(time.date)) {
      setTime((v) => ({ choice: v.choice, date: "" }));
      return;
    }
    const slots = slotsOfDay(days, time.date);
    if (time.slot_id && !slots?.some((s) => s.id === time.slot_id && !s.full)) setTime((v) => ({ choice: v.choice, date: v.date }));
  }, [days, time.date, time.slot_id]);

  /** The fields that still need an answer, with the text each one shows. */
  const missing = (): Partial<Record<"delivery_way" | "city" | "delivery_method" | "delivery_time", MessageKey>> => {
    if (!all.hasMethods) return {};
    if (way === "") return { delivery_way: "DeliveryTime.howRequired" };
    if (way === "delivery" && !city) return { city: "Delivery.cityRequired" };
    if (!method) return { delivery_method: "Delivery.methodRequired" };
    if (!deliveryTimeBody(time)) return { delivery_time: time.choice === "date" ? "DeliveryTime.dayRequired" : "DeliveryTime.whenRequired" };
    return needsSlot(time, days) ? { delivery_time: "DeliveryTime.slotRequired" } : {};
  };

  /** Clears the refused answer and says what to choose again; null when the error is about something else. */
  const refusal = (error: unknown): MessageKey | null => {
    if (typeof error !== "string") return null;
    // #617: the last place in the hours went to another order; the day stays, the hours are chosen again.
    if (error === "delivery_slot_full") {
      setTime((v) => ({ choice: "date", date: v.date }));
      days.reload();
      return "DeliveryTime.slotUnavailable";
    }
    if (DAY_REFUSED.has(error)) {
      setTime({ choice: "date", date: "" });
      days.reload();
      return "DeliveryTime.dayUnavailable";
    }
    // #508 step 6: the server asks for the time answer the form should have sent.
    if (error === "delivery_time_required") return "DeliveryTime.whenRequired";
    const key = ({
      delivery_method_unavailable: "Delivery.methodUnavailable",
      delivery_required: "Delivery.methodRequired",
      no_delivery_method: "Delivery.noMethods",
      unknown_city: "Delivery.cityRequired",
    } as const satisfies Record<string, MessageKey>)[error];
    if (!key) return null;
    setMethodId("");
    return key;
  };

  return {
    options, asksWay, way, setWay: (w: DeliveryWay) => { setWay(w); setMethodId(""); },
    city, setCity, methodId, setMethodId, method, time, setTime, days, onlyPickup,
    isPickup: way === "pickup",
    /** Also while the methods load, as most stores deliver and one without methods asks for nothing else. */
    asksAddress: way === "delivery",
    missing, refusal,
    /** Its part of the order; empty for a store without methods. */
    body: () => (method
      ? { ...(way === "pickup" ? {} : { city }), delivery_method_id: method.id, delivery_time: deliveryTimeBody(time) }
      : {}),
    draft: { way: chosenWay, city, methodId, time } satisfies OrderDeliveryAnswers,
  };
}
