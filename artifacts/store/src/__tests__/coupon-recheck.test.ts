// @vitest-environment jsdom
// #776: a coupon's discount holds only for the cart it was checked against; #763: the pay note follows the gift payer.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

const apiFetch = vi.fn();
vi.mock("@/lib/api-client", () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { useCouponRecheck, couponCartKey } from "@/lib/cart/use-coupon-recheck";
import { EMPTY_GIFT, giftPrepaid } from "@/lib/checkout-gift";
import type { CartItem } from "@/lib/cart/validation";

const line = (id: string, price: number, quantity = 1): CartItem =>
  ({ product_id: id, slug: id, title: id, price, image: null, quantity });
const ok = (discount: number) => new Response(JSON.stringify({ discount_amount: discount }), { status: 200 });

beforeEach(() => apiFetch.mockReset());

describe("useCouponRecheck", () => {
  it("hides a stored discount until it is checked for this cart, then re-checks when a line is removed", async () => {
    apiFetch.mockResolvedValueOnce(ok(7.9)).mockResolvedValueOnce(ok(5.4));
    const onFresh = vi.fn();
    const onRefused = vi.fn();
    const two = [line("a", 54), line("b", 25)];
    const { result, rerender } = renderHook((p: { items: CartItem[]; subtotal: number }) =>
      useCouponRecheck({ code: "QAPASS4", applied: true, ...p, onFresh, onRefused }), { initialProps: { items: two, subtotal: 79 } });
    expect(result.current.fresh).toBe(false);
    await waitFor(() => expect(result.current.fresh).toBe(true));
    expect(onFresh).toHaveBeenLastCalledWith({ discount_amount: 7.9 });

    rerender({ items: [two[0]], subtotal: 54 });
    expect(result.current.fresh).toBe(false);
    await waitFor(() => expect(result.current.fresh).toBe(true));
    expect(onFresh).toHaveBeenLastCalledWith({ discount_amount: 5.4 });
    expect(JSON.parse(apiFetch.mock.calls[1][1].body)).toMatchObject({ code: "QAPASS4", subtotal: 54 });
    expect(onRefused).not.toHaveBeenCalled();
  });

  it("passes the server's refusal on and never marks the coupon fresh", async () => {
    apiFetch.mockResolvedValueOnce(new Response(JSON.stringify({ error: "coupon_min_order" }), { status: 400 }));
    const onRefused = vi.fn();
    const { result } = renderHook(() => useCouponRecheck({
      code: "MIN50", applied: true, items: [line("a", 20)], subtotal: 20, onFresh: vi.fn(), onRefused }));
    await waitFor(() => expect(onRefused).toHaveBeenCalledWith({ error: "coupon_min_order" }));
    expect(result.current.fresh).toBe(false);
  });

  it("asks nothing when no coupon is applied, and keys the cart by line and quantity", () => {
    renderHook(() => useCouponRecheck({ code: "", applied: false, items: [line("a", 5)], subtotal: 5, onFresh: vi.fn(), onRefused: vi.fn() }));
    expect(apiFetch).not.toHaveBeenCalled();
    expect(couponCartKey(10, [line("a", 5, 2)])).not.toBe(couponCartKey(10, [line("a", 10, 1)]));
  });
});

describe("giftPrepaid", () => {
  const on = { ...EMPTY_GIFT, on: true };
  it("is prepaid for a sender-paid gift, cash on delivery otherwise", () => {
    expect(giftPrepaid(true, on, { enabled: true, recipient_can_pay: false })).toBe(true);
    expect(giftPrepaid(true, { ...on, payer: "recipient" }, { enabled: true, recipient_can_pay: true })).toBe(false);
    expect(giftPrepaid(true, { ...on, payer: "recipient" }, { enabled: true, recipient_can_pay: false })).toBe(true);
    expect(giftPrepaid(false, on, { enabled: true, recipient_can_pay: false })).toBe(false);
  });
});
