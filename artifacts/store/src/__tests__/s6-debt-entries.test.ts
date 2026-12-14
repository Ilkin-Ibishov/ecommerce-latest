// @vitest-environment jsdom
// S6 audit M1: the owner can reverse a repayment or write-off once; a seller cannot; a reversal is not reversible.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "en" }) }));

import { DebtEntryList, type DebtEntry } from "@/components/admin/counter/DebtEntryList";

afterEach(cleanup);

const entry = (id: string, kind: DebtEntry["kind"], reverses: string | null = null): DebtEntry => ({
  id, kind, amount: 50, method: kind === "repayment" ? "cash" : null, reason: kind === "repayment" ? null : "typo",
  reverses_entry_id: reverses, created_at: "2026-12-14T08:00:00Z", actor: { full_name: "Owner" },
});

describe("S6 debt entries", () => {
  it("offers Reverse to the owner only on entries not reversed yet", () => {
    const entries = [entry("r1", "repayment"), entry("w1", "write_off"), entry("r2", "repayment"), entry("x1", "reversal", "r2")];
    render(React.createElement(DebtEntryList, { entries, isOwner: true, onDone: () => {} }));
    expect(screen.getAllByText("Admin.Counter.reversalAction")).toHaveLength(2);
    expect(screen.getByText(/Admin.Counter.entryReversed/)).toBeTruthy();
  });

  it("offers no Reverse to a seller", () => {
    render(React.createElement(DebtEntryList, { entries: [entry("r1", "repayment")], isOwner: false, onDone: () => {} }));
    expect(screen.queryByText("Admin.Counter.reversalAction")).toBeNull();
  });

  it("asks for a reason before reversing", () => {
    render(React.createElement(DebtEntryList, { entries: [entry("r1", "repayment")], isOwner: true, onDone: () => {} }));
    fireEvent.click(screen.getByText("Admin.Counter.reversalAction"));
    const save = screen.getByText("Admin.Counter.reversalSave").closest("button")!;
    expect(save.disabled).toBe(true);
  });
});
