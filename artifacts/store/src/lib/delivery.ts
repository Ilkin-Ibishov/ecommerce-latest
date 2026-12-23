import { useEffect, useState } from "react";
import { apiJson } from "@/lib/api-client";
import { methodDeliveryFee, methodFreeRemaining } from "@workspace/order-pricing";

// S10 (design note s10-delivery §4): the fixed city list and the store's switched-on delivery methods, as checkout,
// the phone-order form and the order edit read them. The database prices the fee again; this shows it first.

export interface DeliveryCity {
  name: string;
  region: string;
}

export interface PublicDeliveryMethod {
  id: string;
  name: string;
  price: number;
  free_over: number | null;
  eta_min_days: number | null;
  eta_max_days: number | null;
  reach_all: boolean;
  is_pickup: boolean;
  cities: string[];
  /** #506: the dates an order placed now is promised for; empty for a method without days. */
  promised_from?: string | null;
  promised_to?: string | null;
}

export interface DeliveryOptions {
  cities: DeliveryCity[];
  /** false: the store has no method at all and keeps its old fee rule (no city or method asked). */
  hasMethods: boolean;
  /** The switched-on methods that reach the chosen city (all switched-on ones before a city is chosen). */
  methods: PublicDeliveryMethod[];
  loading: boolean;
  failed: boolean;
}

let citiesCache: Promise<DeliveryCity[]> | null = null;

function loadCities(): Promise<DeliveryCity[]> {
  citiesCache ??= apiJson<DeliveryCity[]>("/delivery-cities").catch((e) => {
    citiesCache = null;
    throw e;
  });
  return citiesCache;
}

export function useDeliveryOptions(city: string): DeliveryOptions {
  const [cities, setCities] = useState<DeliveryCity[]>([]);
  const [hasMethods, setHasMethods] = useState(false);
  const [methods, setMethods] = useState<PublicDeliveryMethod[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    loadCities().then((c) => live && setCities(c)).catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    let live = true;
    setLoading(true);
    const query = city ? `?city=${encodeURIComponent(city)}` : "";
    apiJson<{ has_methods: boolean; methods: PublicDeliveryMethod[] }>(`/delivery-methods${query}`)
      .then((r) => {
        if (!live) return;
        setHasMethods(r.has_methods);
        setMethods(r.methods);
        setFailed(false);
      })
      .catch(() => live && setFailed(true))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [city]);

  return { cities, hasMethods, methods, loading, failed };
}

/** The fee a method charges for these goods (after discount), and how much more makes it free. */
export function feeOf(method: PublicDeliveryMethod, goodsAfterDiscount: number): { fee: number; remaining: number | null } {
  return { fee: methodDeliveryFee(method, goodsAfterDiscount), remaining: methodFreeRemaining(method, goodsAfterDiscount) };
}
