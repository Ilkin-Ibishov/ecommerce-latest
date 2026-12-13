// @vitest-environment jsdom
// S3 AC11: a seller types a receipt line's invoice cost but never reads it back (S2: no cost key for a seller).
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, waitFor } from "@testing-library/react";

vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "en" }) }));

import { ReceiptLinesTable, type ReceiptLineItem } from "@/components/admin/ReceiptLinesTable";

const line = (over: Partial<ReceiptLineItem> = {}): ReceiptLineItem => ({
  id: "l1", variant_id: "v1", sku: "SKU-1", product_title: "Cup", quantity: 10, ...over,
});

afterEach(cleanup);

describe("S3 seller receipt cost", () => {
  it("a seller gets an empty cost field that saves the cost and then shows only that it is saved", async () => {
    const onUpdateLine = vi.fn(async () => undefined);
    render(React.createElement(ReceiptLinesTable, {
      lines: [line()], isDraft: true, isAdmin: false, onDeleteLine: vi.fn(), onUpdateLine,
    }));
    const input = screen.getByLabelText("Admin.Receipts.invoiceCost Cup") as HTMLInputElement;
    expect(input.value).toBe("");
    fireEvent.change(input, { target: { value: "4" } });
    fireEvent.blur(input);
    await waitFor(() => expect(onUpdateLine).toHaveBeenCalledWith("l1", { unit_cost: 4 }));
    await waitFor(() => expect(input.placeholder).toContain("Admin.Receipts.costEntered"));
    expect(input.value).toBe("");
  });

  it("a seller sees no cost column, amount or missing-cost badge", () => {
    render(React.createElement(ReceiptLinesTable, {
      lines: [line()], isDraft: true, isAdmin: false, onDeleteLine: vi.fn(), onUpdateLine: vi.fn(),
    }));
    expect(screen.queryByText("Admin.Receipts.unitCost")).toBeNull();
    expect(screen.queryByText("Admin.Receipts.missingCost")).toBeNull();
  });

  it("a posted receipt gives a seller no cost field", () => {
    render(React.createElement(ReceiptLinesTable, {
      lines: [line()], isDraft: false, isAdmin: false, onDeleteLine: vi.fn(), onUpdateLine: vi.fn(),
    }));
    expect(screen.queryByLabelText("Admin.Receipts.invoiceCost Cup")).toBeNull();
  });
});
