// @vitest-environment jsdom
// #823: counter lookup rows show product title prominently and SKU as secondary metadata.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => k, locale: "az" }),
}));

import { LookupItemList } from "@/components/admin/counter/LookupItemList";
import type { LookupItem } from "@/components/admin/counter/types";

afterEach(cleanup);

function makeItem(overrides: Partial<LookupItem> = {}): LookupItem {
  return {
    variant_id: "v-1",
    product_id: "p-1",
    sku: "SKU-001",
    title: "Test Məhsul",
    image: null,
    options: [],
    price: 25,
    on_hand: 10,
    available: 10,
    reserved_quantity: 0,
    pack_quantity: 1,
    reservations: [],
    ...overrides,
  };
}

describe("LookupItemList (#823)", () => {
  it("shows product title prominently and SKU as secondary text for a single product", () => {
    const item = makeItem({ title: "Qız Qalası", sku: "SKU-123", options: [] });
    render(<LookupItemList items={[item]} onPick={vi.fn()} />);

    const titleEl = screen.getByText("Qız Qalası");
    const skuEl = screen.getByText("SKU-123");

    expect(titleEl.className).toContain("text-lg");
    expect(titleEl.className).toContain("font-semibold");
    expect(skuEl.className).toContain("text-sm");
    expect(skuEl.className).toContain("text-muted-foreground");
  });

  it("shows title with variant options prominently and SKU as secondary text for a variant product", () => {
    const item = makeItem({
      variant_id: "v-2",
      title: "Köynək",
      sku: "SKU-VAR-1",
      options: [
        { name: "Rəng", value: "Qırmızı" },
        { name: "Ölçü", value: "M" },
      ],
    });
    render(<LookupItemList items={[item]} onPick={vi.fn()} />);

    const primaryEl = screen.getByText("Köynək · Qırmızı · M");
    const skuEl = screen.getByText("SKU-VAR-1");

    expect(primaryEl.className).toContain("text-lg");
    expect(primaryEl.className).toContain("font-semibold");
    expect(skuEl.className).toContain("text-sm");
    expect(skuEl.className).toContain("text-muted-foreground");
  });

  it("omits secondary SKU line when sku is null and calls onPick on click", () => {
    const onPick = vi.fn();
    const item = makeItem({ title: "Sadə Məhsul", sku: null });
    render(<LookupItemList items={[item]} onPick={onPick} />);

    const titleEl = screen.getByText("Sadə Məhsul");
    expect(titleEl.parentElement?.querySelectorAll("p")).toHaveLength(1);

    fireEvent.click(screen.getByRole("button"));
    expect(onPick).toHaveBeenCalledExactlyOnceWith(item);
  });
});
