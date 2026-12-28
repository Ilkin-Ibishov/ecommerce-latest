// @vitest-environment jsdom
// #807 (§5): the part of a refund that came off a debt the owner wrote off is shown as its own line, saying no money
// goes back, on the return page and on the money page.
import { describe, it, expect, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup } from "@testing-library/react";
import { ReturnRefunds } from "@/components/admin/returns/ReturnRefunds";
import { REFUND_LABEL } from "@/lib/returns";
import { REFUND_KEYS } from "@/components/admin/money/money-api";

afterEach(cleanup);

describe("a refund off a written-off debt", () => {
  it("is its own line on the return, next to the cash part", () => {
    render(React.createElement(ReturnRefunds, {
      refunds: [{ method: "write_off", amount: 40 }, { method: "cash", amount: 20 }],
      feeRefund: 0,
    }));
    expect(screen.getByText("Admin.Returns.refundWriteOff")).toBeTruthy();
    expect(screen.getByText("Admin.Returns.refundCash")).toBeTruthy();
  });

  it("has a label on the return and on the money page", () => {
    expect(REFUND_LABEL.write_off).toBe("Admin.Returns.refundWriteOff");
    expect(REFUND_KEYS.write_off).toBe("Admin.Money.refundWriteOff");
  });
});
