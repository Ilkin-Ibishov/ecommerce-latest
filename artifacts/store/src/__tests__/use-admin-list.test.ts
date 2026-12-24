// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React, { useState } from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { useAdminList } from "@/lib/hooks/useAdminList";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

interface Item {
  id: string;
  name: string;
}

const h = React.createElement;

describe("SHL-003 & SHL-001: useAdminList deps, refetch, inline fetcher safety, and clamping", () => {
  it("fetches once on mount without looping or aborting when an inline arrow fetcher is passed without deps", async () => {
    let fetchCount = 0;
    let abortedCount = 0;

    function InlineFetcherHarness() {
      const [unrelatedTick, setUnrelatedTick] = useState(0);

      // Intentionally un-memoized inline arrow fetcher with no `deps` option.
      const { rows, loading } = useAdminList<Item>({
        fetcher: async ({ signal }) => {
          fetchCount += 1;
          signal.addEventListener("abort", () => {
            abortedCount += 1;
          });
          return { rows: [{ id: "1", name: "Row 1" }], count: 1 };
        },
        basePath: "/admin/orders",
        pageSize: 25,
      });

      return h(
        "div",
        null,
        h("button", { type: "button", onClick: () => setUnrelatedTick((n) => n + 1) }, "Re-render"),
        h("div", { "data-testid": "tick" }, String(unrelatedTick)),
        h("div", { "data-testid": "loading" }, String(loading)),
        h("div", { "data-testid": "rows" }, rows.map((r) => r.name).join(",")),
      );
    }

    const { hook } = memoryLocation({ path: "/admin/orders" });
    render(h(WouterRouter, { hook, children: h(InlineFetcherHarness) }));

    await waitFor(() => {
      expect(screen.getByTestId("loading").textContent).toBe("false");
      expect(screen.getByTestId("rows").textContent).toBe("Row 1");
    });

    // Triggering parent re-renders creates new inline fetcher identities; must not re-fetch or abort.
    fireEvent.click(screen.getByText("Re-render"));
    fireEvent.click(screen.getByText("Re-render"));
    expect(screen.getByTestId("tick").textContent).toBe("2");
    expect(fetchCount).toBe(1);
    expect(abortedCount).toBe(0);
  });

  it("refetches and resets to page 1 when explicit deps change, and supports refetch()", async () => {
    let callCount = 0;
    const seen: Array<{ status: string; offset: number }> = [];

    function DepsHarness() {
      const [status, setStatus] = useState("pending");

      const { rows, page, refetch } = useAdminList<Item>({
        fetcher: async (args) => {
          callCount += 1;
          seen.push({ status, offset: args.offset });
          return {
            rows: [{ id: String(callCount), name: `${status}-p${args.offset / args.limit + 1}-#${callCount}` }],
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
    render(h(WouterRouter, { hook, children: h(DepsHarness) }));

    await waitFor(() => {
      expect(screen.getByTestId("rows").textContent).toBe("pending-p2-#1");
    });
    expect(screen.getByTestId("page").textContent).toBe("2");

    fireEvent.click(screen.getByText("Set Delivered"));
    await waitFor(() => {
      expect(screen.getByTestId("page").textContent).toBe("1");
      expect(screen.getByTestId("rows").textContent).toBe("delivered-p1-#2");
    });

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
      const { rows, page, loading } = useAdminList<Item>({
        fetcher: async (args) => {
          offsets.push(args.offset);
          return {
            rows: args.offset === 25 ? [{ id: "last", name: "Last Page Row" }] : [],
            count: 40,
          };
        },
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
    render(h(WouterRouter, { hook, children: h(ClampHarness) }));

    await waitFor(() => {
      expect(screen.getByTestId("page").textContent).toBe("2");
      expect(screen.getByTestId("rows").textContent).toBe("Last Page Row");
      expect(screen.getByTestId("loading").textContent).toBe("false");
    });
    expect(offsets).toEqual([200, 25]);
  });
});
