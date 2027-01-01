// @vitest-environment jsdom
// #700: delivery policy page reads live delivery methods, uses accurate #615 WhatsApp copy and sets the page title.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup } from "@testing-library/react";

const defaultDelivery = () => ({
  cities: [],
  hasMethods: true,
  loading: false,
  failed: false,
  methods: [
    { id: "m1", name: "Bakı daxili", price: 5, free_over: 150, eta_min_days: 1, eta_max_days: 1, reach_all: false, is_pickup: false, cities: ["Bakı"] },
    { id: "m2", name: "Mağazadan götürmə", price: 0, free_over: null, eta_min_days: null, eta_max_days: null, reach_all: true, is_pickup: true, cities: [] },
  ],
});

const state = vi.hoisted(() => ({
  delivery: {
    cities: [] as Array<{ name: string; region: string }>,
    hasMethods: true,
    loading: false,
    failed: false,
    methods: [] as Array<{
      id: string; name: string; price: number; free_over: number | null;
      eta_min_days: number | null; eta_max_days: number | null;
      reach_all: boolean; is_pickup: boolean; cities: string[];
    }>,
  },
  settings: { delivery_fee_azn: null, free_delivery_threshold_azn: null },
  usePageTitle: vi.fn(),
}));

vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => k, locale: "az" }),
}));
vi.mock("@/lib/settings/context", () => ({
  useSettings: () => ({ settings: state.settings, getStoreName: () => "Golden Gifts" }),
}));
vi.mock("@/lib/delivery", () => ({
  useDeliveryOptions: () => state.delivery,
}));
vi.mock("@/lib/usePageTitle", () => ({
  usePageTitle: (...args: unknown[]) => state.usePageTitle(...args),
}));

import { DeliveryPage } from "@/pages/storefront/PoliciesPage";
import { cmsPageHref } from "@/lib/nav-pages";

beforeEach(() => {
  state.delivery = defaultDelivery();
  state.usePageTitle.mockClear();
});

afterEach(() => {
  cleanup();
});

describe("DeliveryPage (#700)", () => {
  it("lists delivery methods with fee, free threshold and ETA instead of legacy nulls", () => {
    render(<DeliveryPage locale="az" />);
    expect(screen.getByText("Bakı daxili")).toBeTruthy();
    expect(screen.getByText("5.00 AZN")).toBeTruthy();
    expect(screen.getByText("Delivery.free")).toBeTruthy();
    expect(screen.getByText(/Delivery\.etaOne/)).toBeTruthy();
    expect(screen.getByText(/TrustBadges\.freeDeliverySubtitle/)).toBeTruthy();
    expect(screen.queryByText("Checkout.deliveryToldAtConfirmation")).toBeNull();
    expect(screen.queryByText(/1-3 iş günü/)).toBeNull();
    expect(state.usePageTitle).toHaveBeenCalledWith("az", "StoreBuy.info.delivery");
  });

  it("shows a loading placeholder instead of legacy fallback cards while fetching methods", () => {
    state.delivery = { cities: [], hasMethods: false, loading: true, failed: false, methods: [] };
    render(<DeliveryPage locale="az" />);
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.queryByText("Checkout.deliveryToldAtConfirmation")).toBeNull();
    expect(screen.queryByText(/1-3 iş günü/)).toBeNull();
  });

  it("uses #615-accurate WhatsApp wording", () => {
    render(<DeliveryPage locale="az" />);
    expect(screen.getByText(/yola düşəndə WhatsApp/)).toBeTruthy();
    expect(screen.queryByText(/statusunu WhatsApp vasitəsilə izləmək/)).toBeNull();
  });

  it("falls back to legacy summary cards when the store has no delivery methods", () => {
    state.delivery = { cities: [], hasMethods: false, loading: false, failed: false, methods: [] };
    render(<DeliveryPage locale="az" />);
    expect(screen.getByText("Checkout.deliveryToldAtConfirmation")).toBeTruthy();
    expect(screen.getByText(/1-3 iş günü/)).toBeTruthy();
  });

  it("routes CMS slug delivery to the unified policies page", () => {
    expect(cmsPageHref("az", "delivery")).toBe("/az/policies/delivery");
    expect(cmsPageHref("ru", "about")).toBe("/ru/page/about");
  });
});
