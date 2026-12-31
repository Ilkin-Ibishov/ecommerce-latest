// @vitest-environment jsdom
// #913: the product page gift row and the cart's "Bu sifariş hədiyyədir" switch, shown only with the gift module on.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const m = vi.hoisted(() => ({
  settings: { gift: { enabled: true, recipient_can_pay: false } as { enabled: boolean; recipient_can_pay: boolean } | undefined },
}));

vi.mock("@/lib/i18n/context");
vi.mock("@/lib/settings/context", () => ({
  useSettings: () => ({ settings: { delivery_fee_azn: null, free_delivery_threshold_azn: null, ...m.settings } }),
}));

import { CartGiftSwitch } from "@/components/storefront/cart/CartGiftSwitch";
import { InfoRows } from "@/components/storefront/product-detail/InfoRows";
import { readGiftIntent, setGiftIntent } from "@/lib/cart/gift-intent";

const withRouter = (child: React.ReactElement) =>
  React.createElement(WouterRouter, { hook: memoryLocation({ path: "/az/products/x" }).hook, children: child });

beforeEach(() => {
  localStorage.clear();
  m.settings.gift = { enabled: true, recipient_can_pay: false };
});
afterEach(cleanup);

describe("gift intent (#913)", () => {
  it("is off until chosen, kept while on and removed when turned off", () => {
    expect(readGiftIntent()).toBe(false);
    setGiftIntent(true);
    expect(readGiftIntent()).toBe(true);
    setGiftIntent(false);
    expect(readGiftIntent()).toBe(false);
    expect(localStorage.getItem("gift_intent")).toBeNull();
  });

  it("reads anything but a stored true as off", () => {
    localStorage.setItem("gift_intent", JSON.stringify("yes"));
    expect(readGiftIntent()).toBe(false);
  });
});

describe("CartGiftSwitch (#913)", () => {
  it("is not shown while the shop has the gift module off", () => {
    m.settings.gift = { enabled: false, recipient_can_pay: false };
    render(React.createElement(CartGiftSwitch));
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("is not shown on old cached settings without the gift module", () => {
    m.settings.gift = undefined;
    render(React.createElement(CartGiftSwitch));
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("starts off, remembers the choice and follows a change made elsewhere", () => {
    render(React.createElement(CartGiftSwitch));
    const sw = screen.getByRole("switch", { name: "StoreBuy.gift.cartSwitch" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(sw.getAttribute("aria-describedby")).toBeTruthy();
    fireEvent.click(sw);
    expect(readGiftIntent()).toBe(true);
    expect(sw.getAttribute("aria-checked")).toBe("true");
    act(() => setGiftIntent(false)); // the checkout turned the gift off
    expect(sw.getAttribute("aria-checked")).toBe("false");
  });
});

describe("InfoRows gift row (#913)", () => {
  it("says the product can be sent as a gift when the module is on", () => {
    render(withRouter(React.createElement(InfoRows, { locale: "az" })));
    expect(screen.getByText("StoreBrowse.product.giftTitle")).toBeTruthy();
    expect(screen.getByText("StoreBrowse.product.giftBody")).toBeTruthy();
  });

  it("has no gift row when the module is off", () => {
    m.settings.gift = { enabled: false, recipient_can_pay: false };
    render(withRouter(React.createElement(InfoRows, { locale: "az" })));
    expect(screen.queryByText("StoreBrowse.product.giftTitle")).toBeNull();
  });
});
