// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { DataTable, type Column } from "@/components/admin/DataTable";

// Pul audit 2026-12-24: on a phone a money list is two short lines per row, on a wide screen it stays a table.
interface Row { id: string; kind: string; amount: string; when: string; who: string | null }
const rows: Row[] = [{ id: "a", kind: "Top up", amount: "20.00 AZN", when: "24.12 10:00", who: null }];
const columns: Column<Row>[] = [
  { key: "kind", header: "Kind", cell: (r) => r.kind },
  { key: "amount", header: "Amount", align: "right", cell: (r) => r.amount },
];
const table = () => render(
  <DataTable columns={columns} rows={rows} loading={false} getRowKey={(r) => r.id} empty={null} caption="Moves"
    mobileRow={(r) => ({ title: r.kind, amount: r.amount, meta: [r.when, r.who, ""] })} />,
);
const setPhone = (phone: boolean) => {
  window.matchMedia = ((query: string) => ({ matches: phone && query === "(max-width: 767px)", addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
};

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, "matchMedia");
});

describe("DataTable mobileRow", () => {
  it("shows one list item per row on a phone, with empty facts dropped", () => {
    setPhone(true);
    table();
    expect(screen.queryByRole("table")).toBeNull();
    const item = screen.getByRole("listitem");
    expect(item.textContent).toContain("Top up");
    expect(item.textContent).toContain("20.00 AZN");
    expect(screen.getByText("24.12 10:00").textContent).toBe("24.12 10:00");
    expect(screen.getByRole("list", { name: "Moves" })).toBeTruthy();
  });

  it("keeps the table on a wide screen and where matchMedia is missing", () => {
    setPhone(false);
    table();
    expect(screen.getByRole("table")).toBeTruthy();
    cleanup();
    Reflect.deleteProperty(window, "matchMedia");
    table();
    expect(screen.getByRole("table")).toBeTruthy();
    expect(screen.queryByRole("listitem")).toBeNull();
  });
});

describe("margin rows", async () => {
  const { marginPercentText } = await import("@/components/admin/margin-rows");
  it("shows the percent with one decimal, and a dash when no cost was kept", () => {
    expect(marginPercentText({ units_sold: 2, revenue: 100, cogs: 50, gross_margin: 50, margin_percent: 50 })).toBe("50.0%");
    expect(marginPercentText({ units_sold: 2, revenue: 100, cogs: 0, gross_margin: 100, margin_percent: 100 })).toBe("—");
  });
});
