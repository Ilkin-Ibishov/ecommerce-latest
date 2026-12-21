// @vitest-environment jsdom
// S4 AC 21 (screen): the loss report is the owner's, opens on this Asia/Baku week (Monday to Sunday), groups rows per
// staff member with the courier row last, and keeps write-offs per reason.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup, within, fireEvent, waitFor } from "@testing-library/react";
import LossReportPage from "@/pages/admin/LossReportPage";
import { bakuWeek, groupLossRows, totalsByKind } from "@/pages/admin/loss-report/group";

const mocks = vi.hoisted(() => ({ adminJson: vi.fn(), isAdmin: true }));
vi.mock("@/lib/admin-fetch", () => ({ adminJson: mocks.adminJson }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor(mocks.isAdmin ? "admin" : "staff") }; });

const rows = [
  { actor_id: null, actor_name: null, kind: "courier_not_returned", reason: null, units: 2, value: 30 },
  { actor_id: "u-seller", actor_name: "Aysel", kind: "write_off", reason: "lost", units: 1, value: 4 },
  { actor_id: "u-seller", actor_name: "Aysel", kind: "till_correction", reason: null, units: 2, value: 6 },
  { actor_id: "u-owner", actor_name: "Bahruz", kind: "write_off", reason: "damaged", units: 3, value: 9.5 },
  { actor_id: "u-owner", actor_name: "Bahruz", kind: "write_off", reason: "lost", units: 1, value: 4 },
] as const;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isAdmin = true;
});
afterEach(() => cleanup());

describe("S4 loss report page", () => {
  it("loads this Baku week and shows one table per staff member, then the courier row, then the totals", async () => {
    mocks.adminJson.mockResolvedValueOnce({ from: "2026-12-14", to: "2026-12-20", rows });
    render(React.createElement(LossReportPage));

    const week = bakuWeek(Date.now());
    await waitFor(() =>
      expect(mocks.adminJson).toHaveBeenCalledWith(`/api/admin/reports/losses?from=${week.from}&to=${week.to}`),
    );
    const tables = await screen.findAllByRole("table");
    expect(tables.map((t) => t.querySelector("caption")?.textContent)).toEqual([
      "Aysel",
      "Bahruz",
      "Admin.StockLoss.courierRow",
      "Admin.StockLoss.grandTotal",
    ]);
    const aysel = within(tables[0]).getAllByRole("row").slice(1).map((r) => r.textContent);
    expect(aysel[0]).toContain("Admin.StockLoss.kind_till_correction");
    expect(aysel[1]).toContain("Admin.WriteOffReasons.lost");
    const totals = within(tables[3]).getAllByRole("row").slice(1).map((r) => r.textContent ?? "");
    expect(totals.find((r) => r.includes("Admin.WriteOffReasons.lost"))).toContain("8.00");
  });

  it("asks again for the dates the owner picks", async () => {
    mocks.adminJson.mockResolvedValue({ from: "2026-12-01", to: "2026-12-07", rows: [] });
    render(React.createElement(LossReportPage));
    expect(await screen.findByText("Admin.StockLoss.empty")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Admin.StockLoss.from"), { target: { value: "2026-12-01" } });
    fireEvent.change(screen.getByLabelText("Admin.StockLoss.to"), { target: { value: "2026-12-07" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.StockLoss.apply" }));
    await waitFor(() => expect(mocks.adminJson).toHaveBeenLastCalledWith("/api/admin/reports/losses?from=2026-12-01&to=2026-12-07"));
  });

  it("shows a seller the owner-only notice and asks for nothing", () => {
    mocks.isAdmin = false;
    render(React.createElement(LossReportPage));
    expect(screen.getByText("Admin.StockLoss.ownerOnlyNotice")).toBeTruthy();
    expect(mocks.adminJson).not.toHaveBeenCalled();
  });
});

describe("loss report grouping", () => {
  it("bakuWeek is Monday to Sunday in Baku time", () => {
    // Sunday 2026-12-13 21:00 UTC is Monday 01:00 in Baku.
    expect(bakuWeek(Date.UTC(2026, 11, 13, 21, 0))).toEqual({ from: "2026-12-14", to: "2026-12-20" });
    expect(bakuWeek(Date.UTC(2026, 11, 13, 19, 0))).toEqual({ from: "2026-12-07", to: "2026-12-13" });
  });

  it("totals per kind keep write-off reasons apart and never add kinds together", () => {
    const totals = totalsByKind(rows);
    expect(totals.map((l) => [l.kind, l.reason, l.units, l.value])).toEqual([
      ["till_correction", null, 2, 6],
      ["write_off", "damaged", 3, 9.5],
      ["write_off", "lost", 2, 8],
      ["courier_not_returned", null, 2, 30],
    ]);
    expect(groupLossRows(rows).map((g) => g.key)).toEqual(["u-seller", "u-owner", "courier"]);
  });
});
