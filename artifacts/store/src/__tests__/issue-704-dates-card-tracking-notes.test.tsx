// @vitest-environment jsdom
// #704: Azerbaijani date formatting (no Chrome "M12 24"), OrderCard delivery day, OrderTracking notes.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("@/lib/i18n/context");
vi.mock("@/lib/cart/context", () => ({ useCart: () => ({ addItem: vi.fn(() => true) }) }));
vi.mock("@/lib/api-client", () => ({ apiFetch: vi.fn() }));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));

import { formatDisplayDate } from "@/lib/az-dates";
import { OrderCard } from "@/components/storefront/profile/OrderCard";
import { OrderDetailsCard } from "@/components/storefront/order/OrderDetailsCard";
import { StatusStepper } from "@/components/storefront/order/StatusStepper";
import { ProductReviews } from "@/components/storefront/product-detail/ProductReviews";

afterEach(() => cleanup());

describe("formatDisplayDate (#704)", () => {
  const sample = new Date(2026, 11, 24, 13, 19); // 24 Dec 2026, 13:19 local

  it("formats az dates with AZ_MONTHS instead of Intl M12", () => {
    expect(formatDisplayDate(sample, "az")).toBe("24 dekabr");
    expect(formatDisplayDate(sample, "az", { year: true })).toBe("24 dekabr 2026");
    expect(formatDisplayDate(sample, "az", { year: true, time: true })).toBe("24 dekabr 2026, 13:19");
    expect(formatDisplayDate(sample, "az", { time: true, shortMonth: true })).toBe("24 dekabr, 13:19");
  });

  it("formats en and ru dates without M12 and returns em-dash for invalid inputs", () => {
    expect(formatDisplayDate(sample, "en")).toBe("24 December");
    expect(formatDisplayDate(sample, "en", { year: true })).toBe("24 December 2026");
    expect(formatDisplayDate(sample, "ru", { year: true })).toMatch(/24\s+декабря\s+2026/);
    expect(formatDisplayDate(null, "az")).toBe("—");
    expect(formatDisplayDate("", "az")).toBe("—");
    expect(formatDisplayDate("not-a-date", "az")).toBe("—");
  });
});

describe("OrderCard (#704)", () => {
  it("shows az date and selected delivery day with slot hours", () => {
    const localTs = new Date(2026, 11, 24, 13, 19).toISOString();
    const order = {
      id: "11111111-1111-4111-8111-111111111111",
      order_number: 42,
      status: "preparing",
      created_at: localTs,
      total_azn: 55,
      delivery_address: "Nizami 10",
      delivery_time_choice: "date",
      promised_from: "2026-12-24",
      delivery_slot_start: "14:00:00",
      delivery_slot_end: "18:00:00",
      order_items: [{ id: "i1", quantity: 1, product_title_snapshot: "Gül", line_total: 55 }],
    };

    render(<OrderCard order={order} locale="az" />);
    expect(screen.getByRole("heading", { name: /#42 · 24 dekabr/ })).toBeTruthy();
    expect(screen.getByText(/24 dekabr 2026, 13:19/)).toBeTruthy();
    expect(screen.getByText(/DeliveryTime\.when: 24 dekabr, cümə axşamı · 14:00–18:00/)).toBeTruthy();
  });
});

describe("OrderDetailsCard notes (#704)", () => {
  const baseOrder = {
    customer_name: "Aysel",
    delivery_address: "Nizami 10",
    total_azn: 40,
    discount_azn: 0,
    delivery_fee_azn: 0,
    order_items: [],
  };

  it("renders customer notes when present", () => {
    render(<OrderDetailsCard order={{ ...baseOrder, notes: "Açıqça: Ad günün mübarək!" }} feeKnown />);
    expect(screen.getByText("OrderTracking.note")).toBeTruthy();
    expect(screen.getByText("Açıqça: Ad günün mübarək!")).toBeTruthy();
  });

  it("omits the note row when notes are empty", () => {
    render(<OrderDetailsCard order={{ ...baseOrder, notes: null }} feeKnown />);
    expect(screen.queryByText("OrderTracking.note")).toBeNull();
  });
});

describe("StatusStepper & ProductReviews az dates (#704)", () => {
  it("formats step timestamps and review dates in az", () => {
    const localTs = new Date(2026, 10, 26, 9, 5).toISOString();
    render(
      <StatusStepper
        status="phone_verified"
        locale="az"
        history={[{ old_status: null, new_status: "pending", changed_at: localTs }]}
      />,
    );
    expect(screen.getByText("26 noyabr, 09:05")).toBeTruthy();

    cleanup();
    render(
      <ProductReviews
        productId="p1"
        avgRating={5}
        ratedCount={1}
        userId={null}
        locale="az"
        onSignIn={vi.fn()}
        comments={[{ id: "c1", content: "Əla", rating: 5, created_at: localTs, users: { full_name: "Nigar" } }]}
      />,
    );
    expect(screen.getByText("26 noyabr 2026")).toBeTruthy();
  });
});
