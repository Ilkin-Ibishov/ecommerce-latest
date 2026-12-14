// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";

// #349: the seller names the new sale; the box sends its number and reloads the return.
const mocks = vi.hoisted(() => ({ adminJson: vi.fn() }));
vi.mock("@/lib/admin-fetch", () => ({ adminJson: mocks.adminJson, adminFetch: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "en" }) }));

import { ExchangeBox } from "@/components/admin/returns/ExchangeBox";

afterEach(() => { cleanup(); mocks.adminJson.mockReset(); });

describe("ExchangeBox (#349)", () => {
  it("shows what the new sale must take and sends the sale number", async () => {
    mocks.adminJson.mockResolvedValue({ status: "posted" });
    const onDone = vi.fn();
    render(React.createElement(ExchangeBox, { returnId: "r-1", needs: [{ method: "cash", amount: 10 }], onDone }));
    expect(screen.getByText("Admin.Returns.refundCash")).toBeTruthy();
    const button = screen.getByRole("button", { name: "Admin.Returns.exchangeSubmit" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "#42" } });
    fireEvent.click(button);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(mocks.adminJson).toHaveBeenCalledWith("/api/admin/returns/r-1/exchange", { method: "POST", body: JSON.stringify({ sale_number: 42 }) });
  });
});
