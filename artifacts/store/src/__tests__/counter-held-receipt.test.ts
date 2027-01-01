// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { renderHook, act, cleanup } from "@testing-library/react";
import { useCounterSale } from "@/components/admin/counter/useCounterSale";
import { I18nProvider } from "@/lib/i18n/context";
import type { CartLine } from "@/components/admin/counter/types";

const sampleLine: CartLine = {
  key: "v1",
  variant_id: "v1",
  title: "Item",
  options: "",
  quantity: 1,
  unit_price: 25,
  list_price: 25,
  on_hand: 10,
  available: 10,
  reserved_quantity: 0,
  reservations: [],
};

function stubSaleResponse(body: Record<string, unknown>) {
  const fetchSpy = vi.fn().mockResolvedValue(
    new Response(JSON.stringify(body), {
      status: 201,
      headers: { "Content-Type": "application/json" },
    }),
  );
  vi.stubGlobal("fetch", fetchSpy);
}

function renderSaleHook(onPosted = vi.fn()) {
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(I18nProvider, { locale: "en", includeAdmin: true, children });
  return renderHook(
    () =>
      useCounterSale({
        lines: [sampleLine],
        displayedTotal: 25,
        legs: [{ method: "cash", amount: 25 }],
        customerId: null,
        discount: "0",
        tenderedAmount: "30",
        onPosted,
        onWithdrawn: vi.fn(),
      }),
    { wrapper },
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("useCounterSale held sale receipt guard (#821)", () => {
  it("keeps completedReceipt null and shows withdrawable outcome when held for approval", async () => {
    const onPosted = vi.fn();
    stubSaleResponse({
      id: "sale-held-approval",
      sale_number: 41,
      total_amount: 25,
      status: "needs_owner",
      needs_owner_reason: "approval",
      approval_reasons: ["discount_limit"],
    });

    const { result } = renderSaleHook(onPosted);
    await act(async () => {
      await result.current.complete();
    });

    expect(result.current.completedReceipt).toBeNull();
    expect(result.current.outcome).toMatchObject({
      kind: "needs_owner",
      saleId: "sale-held-approval",
      withdrawable: true,
    });
    expect(result.current.outcome?.text).toContain("Do not hand over the goods until the owner approves.");
    expect(onPosted).toHaveBeenCalledTimes(1);
  });

  it("keeps completedReceipt null and shows needs_owner outcome when held for short stock", async () => {
    const onPosted = vi.fn();
    stubSaleResponse({
      id: "sale-held-stock",
      sale_number: 42,
      total_amount: 25,
      status: "needs_owner",
      needs_owner_reason: "on_hand",
    });

    const { result } = renderSaleHook(onPosted);
    await act(async () => {
      await result.current.complete();
    });

    expect(result.current.completedReceipt).toBeNull();
    expect(result.current.outcome).toMatchObject({
      kind: "needs_owner",
      saleId: "sale-held-stock",
    });
    expect(result.current.outcome?.withdrawable).toBeUndefined();
    expect(result.current.outcome?.text).toContain("Do not hand over the goods until the owner approves.");
    expect(onPosted).toHaveBeenCalledTimes(1);
  });

  it("opens completedReceipt with sale id, tendered and change for a posted sale", async () => {
    const onPosted = vi.fn();
    stubSaleResponse({
      id: "sale-posted-1",
      sale_number: 43,
      total_amount: 25,
      status: "posted",
    });

    const { result } = renderSaleHook(onPosted);
    await act(async () => {
      await result.current.complete();
    });

    expect(result.current.completedReceipt).toEqual({
      id: "sale-posted-1",
      tendered: 30,
      change: 5,
    });
    expect(result.current.outcome).toMatchObject({
      kind: "posted",
      saleId: "sale-posted-1",
    });
    expect(onPosted).toHaveBeenCalledTimes(1);
  });
});
