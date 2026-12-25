// @vitest-environment jsdom
// #287 G3: gift orders in the admin: "Hədiyyə" and "Sürpriz" in the order list, the gift panel on the order page.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("wouter");
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "az" }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));

import { OrderMarkBadges } from "@/components/admin/order-desk/OrderMarkBadges";
import { OrderGiftPanel } from "@/pages/admin/order-detail/OrderGiftPanel";

const gift = {
  recipient_name: "Leyla", recipient_phone: "+994501112233", card_text: "Ad günün mübarək", card_from: null,
  hide_prices: true, payer: "sender", call_first: "sender",
};

afterEach(cleanup);

describe("gift orders in the admin", () => {
  it("marks a gift in the order list, and a surprise when prices are hidden", () => {
    render(<OrderMarkBadges mark={undefined} gift={{ hidePrices: true }} />);
    expect(screen.getByText("Admin.GiftOrders.badge")).toBeTruthy();
    expect(screen.getByText("Admin.GiftOrders.badgeSurprise")).toBeTruthy();
    cleanup();
    render(<OrderMarkBadges mark={undefined} gift={{ hidePrices: false }} />);
    expect(screen.queryByText("Admin.GiftOrders.badgeSurprise")).toBeNull();
    cleanup();
    const { container } = render(<OrderMarkBadges mark={undefined} />);
    expect(container.textContent).toBe("");
  });

  it("warns that an unpaid sender-paid gift cannot go out, and links both print-outs", () => {
    render(<OrderGiftPanel orderId="o1" gift={gift} status="ready_for_dispatch" toCollect={45} />);
    expect(screen.getByText("Admin.GiftOrders.unpaid")).toBeTruthy();
    expect(screen.getByText("Leyla")).toBeTruthy();
    expect(screen.getByText(/Admin.GiftOrders.anonymous/)).toBeTruthy();
    const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(expect.arrayContaining(["/admin/orders/o1/gift-print?mode=card", "/admin/orders/o1/gift-print?mode=slip"]));
  });

  it("shows no payment warning once the gift is paid, or when the recipient pays", () => {
    render(<OrderGiftPanel orderId="o1" gift={gift} status="ready_for_dispatch" toCollect={0} />);
    expect(screen.queryByText("Admin.GiftOrders.unpaid")).toBeNull();
    cleanup();
    render(<OrderGiftPanel orderId="o1" gift={{ ...gift, payer: "recipient", hide_prices: false }} status="ready_for_dispatch" toCollect={45} />);
    expect(screen.queryByText("Admin.GiftOrders.unpaid")).toBeNull();
  });
});
