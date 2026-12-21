// @vitest-environment jsdom
// S4 AC 11, 13, 16 at the till: taking reserved units needs the seller's confirm before payment,
// the "there are N" count goes only on a short line with no reservation, and the pick-up sends its method.
import { describe, it, expect, vi, afterEach } from "vitest";
import React, { useState } from "react";
import { render, fireEvent, screen, cleanup, waitFor } from "@testing-library/react";

vi.mock("@/lib/i18n/context");
// #441: a till sale taking reserved units reads the order hold queue; here no order holds anything.
vi.mock("@/lib/supabase/client", () => {
  const empty = Promise.resolve({ data: [], error: null });
  const builder = { select: () => builder, eq: () => empty, in: () => empty };
  return { createClient: () => ({ from: () => builder }) };
});
const adminJson = vi.fn();
vi.mock("@/lib/admin-fetch", async () => {
  const actual = await vi.importActual<typeof import("@/lib/admin-fetch")>("@/lib/admin-fetch");
  return {
    ...actual,
    adminJson: (...args: unknown[]) => adminJson(...args),
    adminFetch: vi.fn(async () => new Response(JSON.stringify([{
      id: "r1", reservation_number: "RES-1", customer_name: "Aysel", customer_phone: "", agreed_price: 30, paid_amount: 20, quantity: 1,
    }]), { status: 200 })),
  };
});

import { HappenedSection } from "@/components/admin/notifications/HappenedSection";
import { CounterCheckoutPanel } from "@/components/admin/counter/CounterCheckoutPanel";
import { PickupPanel } from "@/components/admin/counter/PickupPanel";
import { counterSaleErrorKey } from "@/components/admin/counter/counterSaleError";
import { correctableLineKeys, countsToSend, reservedTakes, reservedTakesSignature } from "@/components/admin/counter/till-checks";
import type { CartLine } from "@/components/admin/counter/types";

afterEach(() => { cleanup(); adminJson.mockReset(); });

const line = (over: Partial<CartLine>): CartLine => ({
  key: "k1", variant_id: "v1", title: "Shirt", options: "", quantity: 1, unit_price: 10, list_price: 10,
  on_hand: 3, available: 1, reserved_quantity: 2, reservations: [], bundle_id: null, ...over,
});

function Panel({ lines, onComplete }: { lines: CartLine[]; onComplete: () => void }) {
  const takes = reservedTakes(lines);
  const sig = reservedTakesSignature(takes);
  const [confirmed, setConfirmed] = useState<string | null>(null);
  return React.createElement(CounterCheckoutPanel, {
    priced: { bundle_discount: 0, total_amount: 20 }, isOwner: false, discount: "", onDiscountChange: () => {},
    // S6: the payment state is one object (useTillPayment); a card sale needs nothing more before Complete.
    till: {
      choice: "card", setChoice: () => {}, split: {}, setSplit: () => {}, customer: null, setCustomer: () => {},
      cardToCardLabel: "", legs: [{ method: "card", amount: 20 }], problem: null, debtAmount: 0, needsCustomer: false, reset: () => {},
    },
    tenderedAmount: "", onTenderedAmountChange: () => {},
    hasValidCashTender: true, changeAmount: 0, pending: false, outcome: null, hasLines: true,
    onCompleteClick: onComplete, onViewReceipt: () => {}, onWithdraw: () => {},
    reservedTakes: takes, reservedConfirmed: takes.length > 0 && confirmed === sig,
    onReservedConfirmedChange: (ok: boolean) => setConfirmed(ok ? sig : null),
  });
}

describe("S4 AC13: a till sale that takes reserved units", () => {
  it("counts the reserved units the cart takes", () => {
    expect(reservedTakes([line({ quantity: 2 })])).toEqual([{ variant_id: "v1", title: "Shirt", units: 1, quantity: 2 }]);
    expect(reservedTakes([line({ quantity: 1 })])).toEqual([]);
    expect(reservedTakes([line({ quantity: 3 })])[0].units).toBe(2);
    expect(reservedTakes([line({ quantity: 5, reserved_quantity: 0, available: 3 })])).toEqual([]);
  });

  it("shows a warning and holds payment until the seller confirms", () => {
    const onComplete = vi.fn();
    render(React.createElement(Panel, { lines: [line({ quantity: 2 })], onComplete }));
    expect(screen.getByText("Admin.Counter.reservedTakeWarning")).toBeTruthy();
    const complete = screen.getByRole("button", { name: "Admin.Counter.complete" }) as HTMLButtonElement;
    expect(complete.disabled).toBe(true);
    fireEvent.click(complete);
    expect(onComplete).not.toHaveBeenCalled();

    fireEvent.click(screen.getByLabelText("Admin.Counter.reservedTakeConfirm"));
    expect(complete.disabled).toBe(false);
    fireEvent.click(complete);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("asks nothing when the cart leaves reserved units alone", () => {
    render(React.createElement(Panel, { lines: [line({ quantity: 1 })], onComplete: vi.fn() }));
    expect(screen.queryByText("Admin.Counter.reservedTakeWarning")).toBeNull();
    expect((screen.getByRole("button", { name: "Admin.Counter.complete" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a changed cart needs a new confirm", () => {
    expect(reservedTakesSignature(reservedTakes([line({ quantity: 2 })])))
      .not.toBe(reservedTakesSignature(reservedTakes([line({ quantity: 3 })])));
  });
});

describe("S4 AC11: the seller's count on a short line", () => {
  const short = line({ quantity: 3, on_hand: 1, available: 1, reserved_quantity: 0 });

  it("goes only on a tracked plain line short of on hand with nothing reserved", () => {
    expect(correctableLineKeys([short]).has("k1")).toBe(true);
    expect(correctableLineKeys([{ ...short, reserved_quantity: 1, available: 0 }]).size).toBe(0);
    expect(correctableLineKeys([{ ...short, available: null }]).size).toBe(0);
    expect(correctableLineKeys([{ ...short, bundle_id: "b1" }]).size).toBe(0);
    expect(correctableLineKeys([{ ...short, quantity: 1 }]).size).toBe(0);
  });

  it("is sent only when whole, above on hand and at most the cart's quantity", () => {
    expect(countsToSend([{ ...short, counted_quantity: 3 }]).get("k1")).toBe(3);
    expect(countsToSend([{ ...short, counted_quantity: 2 }]).get("k1")).toBe(2);
    expect(countsToSend([{ ...short, counted_quantity: 4 }]).size).toBe(0);
    expect(countsToSend([{ ...short, counted_quantity: 1 }]).size).toBe(0);
    expect(countsToSend([{ ...short, counted_quantity: 2.5 }]).size).toBe(0);
    expect(countsToSend([short]).size).toBe(0);
  });

  it("maps the server's refusals to till messages", () => {
    expect(counterSaleErrorKey(409, "ST077")).toBe("Admin.Counter.tillCountRefused");
    expect(counterSaleErrorKey(409, "ST078")).toBe("Admin.Counter.tillCountReserved");
  });
});

describe("S4 AC16: a hold pick-up at the till", () => {
  it("sends the balance with the chosen method", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    adminJson.mockResolvedValueOnce({});
    render(React.createElement(PickupPanel));
    fireEvent.change(screen.getByLabelText("Admin.Counter.pickupPlaceholder"), { target: { value: "RES-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.Counter.pickupSearch" }));
    const handOver = await screen.findByRole("button", { name: "Admin.Counter.pickupHandOver" });
    fireEvent.click(screen.getByLabelText("Admin.Counter.paymentCard"));
    fireEvent.click(handOver);
    await waitFor(() => expect(adminJson).toHaveBeenCalledTimes(1));
    const [, init] = adminJson.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ final_payment: 10, payment_method: "card" });
  });
});

describe("S4 AC14: the owner's inbox names a till correction", () => {
  it("shows the seller, the item and the units", () => {
    render(React.createElement(HappenedSection, { events: [{
      id: "till-correction-1", kind: "till_correction", time: new Date().toISOString(), actor_id: "u1",
      actor_name: "Seller", unread: true, sku: "SKU-1", units: 2, link: "/admin/counter/sales",
    }] }));
    expect(screen.getByText("Notifications.eventTillCorrection")).toBeTruthy();
  });
});
