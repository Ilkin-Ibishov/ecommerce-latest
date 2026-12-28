// @vitest-environment jsdom
// #782 (§5): a written-off customer debt shows on the loss report (on the owner's row, no unit count) and as its own
// line in the profit receipt, which still adds up to net profit.
import { describe, it, expect, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup } from "@testing-library/react";
import type { LossReportRow } from "@workspace/api-client-react";
import { countsUnits, groupLossRows } from "@/pages/admin/loss-report/group";
import { ProfitReceipt } from "@/components/admin/money/ProfitReceipt";
import type { MoneySummary } from "@/components/admin/money/money-api";

afterEach(cleanup);

describe("debt write-off as a loss", () => {
  it("sits on the owner's row in the loss report and has no unit count", () => {
    const rows: LossReportRow[] = [
      { actor_id: "u-owner", actor_name: "Owner", kind: "debt_write_off", reason: null, units: 0, value: 40 },
      { actor_id: "u-owner", actor_name: "Owner", kind: "void", reason: null, units: 1, value: 10 },
    ];
    const groups = groupLossRows(rows);
    expect(groups.map((g) => g.key)).toEqual(["u-owner"]);
    expect(groups[0].lines.map((l) => l.kind)).toEqual(["void", "debt_write_off"]);
    expect(countsUnits("debt_write_off")).toBe(false);
    expect(countsUnits("write_off")).toBe(true);
  });

  it("is its own line in the profit receipt", () => {
    const summary = {
      revenue: 100, cogs: 50, gross_profit: 50, expenses: {}, expenses_total: 0, commission_actual: 0,
      commission_estimated: 0, debt_written_off: 40, net_profit: 10, lines_without_cost: 0,
    } as unknown as MoneySummary;
    render(React.createElement(ProfitReceipt, { summary }));
    expect(screen.getByText("Admin.MoneyV2.rcDebtWrittenOff")).toBeTruthy();
  });

  it("shows no such line when nothing was written off", () => {
    const summary = {
      revenue: 100, cogs: 50, gross_profit: 50, expenses: {}, expenses_total: 0, commission_actual: 0,
      commission_estimated: 0, debt_written_off: 0, net_profit: 50, lines_without_cost: 0,
    } as unknown as MoneySummary;
    render(React.createElement(ProfitReceipt, { summary }));
    expect(screen.queryByText("Admin.MoneyV2.rcDebtWrittenOff")).toBeNull();
  });
});
