// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React, { useCallback, useState } from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { useAdminList } from "@/lib/hooks/useAdminList";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { Pagination } from "@/components/admin/Pagination";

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

describe("SHL-003 & SHL-001: useAdminList fetcher updates, deps, refetch, and page clamping", () => {
  it("refetches when fetcher identity changes via useCallback deps (e.g. roleFilter / refreshKey)", async () => {
    const fetchLog: Array<{ role: string; offset: number }> = [];

    function UsersHarness() {
      const [role, setRole] = useState("all");
      const [refreshKey, setRefreshKey] = useState(0);

      const fetcher = useCallback(
        async (args: { offset: number; limit: number; search: string; signal: AbortSignal }) => {
          fetchLog.push({ role, offset: args.offset });
          return {
            rows: [{ id: `${role}-${refreshKey}`, name: `${role} user #${refreshKey}` }],
            count: 1,
          };
        },
        [role, refreshKey],
      );

      const { rows, loading } = useAdminList<Item>({
        fetcher,
        basePath: "/admin/users",
        pageSize: 30,
      });

      return h(
        "div",
        null,
        h("button", { type: "button", onClick: () => setRole("admin") }, "Filter Admin"),
        h("button", { type: "button", onClick: () => setRefreshKey((k) => k + 1) }, "Bump Refresh"),
        h("div", { "data-testid": "loading" }, String(loading)),
        h("div", { "data-testid": "rows" }, rows.map((r) => r.name).join(",")),
      );
    }

    const { hook } = memoryLocation({ path: "/admin/users" });
    render(h(WouterRouter, { hook }, h(UsersHarness)));

    await waitFor(() => {
      expect(screen.getByTestId("rows").textContent).toBe("all user #0");
    });

    // Changing role filter changes fetcher identity → must trigger a refetch.
    fireEvent.click(screen.getByText("Filter Admin"));
    await waitFor(() => {
      expect(screen.getByTestId("rows").textContent).toBe("admin user #0");
    });

    // Bumping refreshKey after mutation changes fetcher identity → must trigger a refetch.
    fireEvent.click(screen.getByText("Bump Refresh"));
    await waitFor(() => {
      expect(screen.getByTestId("rows").textContent).toBe("admin user #1");
    });

    expect(fetchLog).toEqual([
      { role: "all", offset: 0 },
      { role: "admin", offset: 0 },
      { role: "admin", offset: 0 },
    ]);
  });

  it("refetches and resets to page 1 when explicit deps change, and supports refetch()", async () => {
    let callCount = 0;
    const seen: Array<{ status: string; offset: number }> = [];

    function DepsHarness() {
      const [status, setStatus] = useState("pending");

      // Intentionally non-memoized inline fetcher — deps controls refetching.
      const { rows, page, refetch } = useAdminList<Item>({
        fetcher: async (args) => {
          callCount += 1;
          seen.push({ status, offset: args.offset });
          return {
            rows: [
              {
                id: String(callCount),
                name: `${status}-p${args.offset / args.limit + 1}-#${callCount}`,
              },
            ],
            count: 60,
          };
        },
        basePath: "/admin/orders",
        pageSize: 25,
        deps: [status],
      });

      return h(
        "div",
        null,
        h("button", { type: "button", onClick: () => setStatus("delivered") }, "Set Delivered"),
        h("button", { type: "button", onClick: refetch }, "Manual Refetch"),
        h("div", { "data-testid": "page" }, String(page)),
        h("div", { "data-testid": "rows" }, rows.map((r) => r.name).join(",")),
      );
    }

    const { hook } = memoryLocation({ path: "/admin/orders", searchPath: "page=2" });
    render(h(WouterRouter, { hook }, h(DepsHarness)));

    await waitFor(() => {
      expect(screen.getByTestId("rows").textContent).toBe("pending-p2-#1");
    });
    expect(screen.getByTestId("page").textContent).toBe("2");

    // Changing deps resets to page 1 and refetches once at offset 0.
    fireEvent.click(screen.getByText("Set Delivered"));
    await waitFor(() => {
      expect(screen.getByTestId("page").textContent).toBe("1");
      expect(screen.getByTestId("rows").textContent).toBe("delivered-p1-#2");
    });

    // Manual refetch() triggers a fresh request without changing URL/deps.
    fireEvent.click(screen.getByText("Manual Refetch"));
    await waitFor(() => {
      expect(screen.getByTestId("rows").textContent).toBe("delivered-p1-#3");
    });

    expect(seen).toEqual([
      { status: "pending", offset: 25 },
      { status: "delivered", offset: 0 },
      { status: "delivered", offset: 0 },
    ]);
  });

  it("clamps out-of-range page numbers to the last valid page", async () => {
    const offsets: number[] = [];

    function ClampHarness() {
      const fetcher = useCallback(
        async (args: { offset: number; limit: number; search: string; signal: AbortSignal }) => {
          offsets.push(args.offset);
          return {
            rows: args.offset === 25 ? [{ id: "last", name: "Last Page Row" }] : [],
            count: 40, // 2 pages at pageSize 25
          };
        },
        [],
      );

      const { rows, page, loading } = useAdminList<Item>({
        fetcher,
        basePath: "/admin/orders",
        pageSize: 25,
      });

      return h(
        "div",
        null,
        h("div", { "data-testid": "page" }, String(page)),
        h("div", { "data-testid": "loading" }, String(loading)),
        h("div", { "data-testid": "rows" }, rows.map((r) => r.name).join(",")),
      );
    }

    const { hook } = memoryLocation({ path: "/admin/orders", searchPath: "page=9" });
    render(h(WouterRouter, { hook }, h(ClampHarness)));

    await waitFor(() => {
      expect(screen.getByTestId("page").textContent).toBe("2");
      expect(screen.getByTestId("rows").textContent).toBe("Last Page Row");
      expect(screen.getByTestId("loading").textContent).toBe("false");
    });
    expect(offsets).toEqual([200, 25]);
  });
});

describe("SHL-001 & SHL-004: DataTable error, loading, and aria-sort semantics", () => {
  const columns: Column<Item>[] = [
    { key: "name", header: "Name", cell: (r) => r.name, sortable: true },
    { key: "id", header: "ID", cell: (r) => r.id },
  ];

  it("renders error alert with retry button instead of empty state when error is set", () => {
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

  it("renders initial loading row with aria-busy=true and omits aria-sort on non-sorted columns", () => {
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

    const table = container.querySelector("table")!;
    expect(table.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByText("Admin.Common.loading")).toBeTruthy();

    const headers = container.querySelectorAll("th");
    expect(headers[0].getAttribute("aria-sort")).toBe("ascending");
    expect(headers[1].hasAttribute("aria-sort")).toBe(false);

    // Sortable header uses an interactive <button type="button">.
    const sortBtn = headers[0].querySelector("button");
    expect(sortBtn).toBeTruthy();
    fireEvent.click(sortBtn!);
    expect(onSort).toHaveBeenCalledWith("name", "desc");
  });

  it("Pagination clamps display when page exceeds totalPages and renders optional totalLabel", () => {
    const { hook } = memoryLocation({ path: "/admin/orders" });
    render(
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
    const prevLink = screen.getByLabelText("Previous page") as HTMLAnchorElement;
    expect(prevLink.getAttribute("href")).toBe("/admin/orders?page=3");
  });
});
