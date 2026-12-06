// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { Pagination } from "@/components/admin/Pagination";
import { SortableHeader } from "@/components/admin/SortableHeader";
import { SearchInput } from "@/components/admin/SearchInput";

vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => k, locale: "en" }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

interface Item {
  id: string;
  name: string;
}

const h = React.createElement;

describe("SHL-001 & SHL-004: DataTable, Pagination, SortableHeader, and SearchInput", () => {
  const columns: Column<Item>[] = [
    { key: "name", header: "Name", cell: (r) => r.name, sortable: true },
    { key: "id", header: "ID", cell: (r) => r.id },
  ];

  it("DataTable renders error alert with retry button instead of empty state when error is set", () => {
    const onRetry = vi.fn();
    render(
      h(DataTable<Item>, {
        columns,
        rows: [],
        loading: false,
        error: new Error("Database offline"),
        onRetry,
        empty: h("tr", null, h("td", { colSpan: 2 }, "No rows")),
        getRowKey: (r) => r.id,
      }),
    );

    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByText("Database offline")).toBeTruthy();
    expect(screen.queryByText("No rows")).toBeNull();

    fireEvent.click(screen.getByText("Admin.Common.retry"));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("DataTable omits region role/tabIndex when caption is absent and attaches them when caption is provided", () => {
    const { container, rerender } = render(
      h(DataTable<Item>, {
        columns,
        rows: [],
        loading: true,
        empty: h("tr", null, h("td", { colSpan: 2 }, "No rows")),
        getRowKey: (r) => r.id,
      }),
    );

    expect(container.querySelector('[role="region"]')).toBeNull();
    expect(container.querySelector("div[tabindex]")).toBeNull();

    rerender(
      h(DataTable<Item>, {
        columns,
        rows: [],
        loading: false,
        caption: "Orders table",
        empty: h("tr", null, h("td", { colSpan: 2 }, "No rows")),
        getRowKey: (r) => r.id,
      }),
    );

    const region = container.querySelector('[role="region"]');
    expect(region).toBeTruthy();
    expect(region?.getAttribute("aria-label")).toBe("Orders table");
    expect(region?.getAttribute("tabindex")).toBe("0");
  });

  it("DataTable renders aria-sort only on active sorted column", () => {
    const onSort = vi.fn();
    const { container } = render(
      h(DataTable<Item>, {
        columns,
        rows: [],
        loading: true,
        sortKey: "name",
        sortDir: "asc",
        onSort,
        empty: h("tr", null, h("td", { colSpan: 2 }, "No rows")),
        getRowKey: (r) => r.id,
      }),
    );

    const headers = container.querySelectorAll("th");
    expect(headers[0].getAttribute("aria-sort")).toBe("ascending");
    expect(headers[1].hasAttribute("aria-sort")).toBe(false);
    fireEvent.click(headers[0].querySelector("button")!);
    expect(onSort).toHaveBeenCalledWith("name", "desc");
  });

  it("Pagination computes prevPage/nextPage from clampedPage for out-of-range page=9 and page=0", () => {
    const { hook } = memoryLocation({ path: "/admin/orders" });
    const { rerender } = render(
      h(
        WouterRouter,
        { hook },
        h(Pagination, {
          page: 9,
          totalPages: 3,
          buildHref: (p: number) => `/admin/orders?page=${p}`,
          totalLabel: "70 total",
        }),
      ),
    );

    expect(screen.getByText(/70 total/)).toBeTruthy();
    expect((screen.getByLabelText("Admin.Common.prevPageAria") as HTMLAnchorElement).getAttribute("href")).toBe(
      "/admin/orders?page=2",
    );
    expect(screen.queryByLabelText("Admin.Common.nextPageAria")).toBeNull();

    rerender(
      h(
        WouterRouter,
        { hook },
        h(Pagination, {
          page: 0,
          totalPages: 3,
          buildHref: (p: number) => `/admin/orders?page=${p}`,
        }),
      ),
    );

    expect(screen.queryByLabelText("Admin.Common.prevPageAria")).toBeNull();
    expect((screen.getByLabelText("Admin.Common.nextPageAria") as HTMLAnchorElement).getAttribute("href")).toBe(
      "/admin/orders?page=2",
    );
  });

  it("SortableHeader adds justify-end to button when className contains text-right", () => {
    const { container } = render(
      h(
        "table",
        null,
        h(
          "thead",
          null,
          h(
            "tr",
            null,
            h(SortableHeader, {
              label: "Price",
              sortKey: "price",
              currentSort: null,
              currentDir: "asc",
              onSort: vi.fn(),
              className: "text-right",
            }),
          ),
        ),
      ),
    );

    const btn = container.querySelector("th button")!;
    expect(btn.className).toContain("justify-end");
  });

  it("SearchInput uses type='text' with role='searchbox' so browser does not render duplicate clear button", () => {
    render(h(SearchInput, { value: "abc", onChange: vi.fn(), debounceMs: 0 }));
    const input = screen.getByRole("searchbox") as HTMLInputElement;
    expect(input.type).toBe("text");
    expect(screen.getByLabelText("Admin.Counter.clearSearch")).toBeTruthy();
  });
});
