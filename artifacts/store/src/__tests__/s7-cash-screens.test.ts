// @vitest-environment jsdom
// S7 cash box screens (docs/archive/design-notes/s7-till-close.md §5): the count's arithmetic, the close's guards,
// and a movement's resend key (a lost answer never records it twice).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ adminJson: vi.fn() }));

// #541: these screens follow permissions; the tests render them as the owner.
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor("admin") }; });
vi.mock("@/lib/admin-fetch", async () => {
  const actual = await vi.importActual<typeof import("@/lib/admin-fetch")>("@/lib/admin-fetch");
  return { ...actual, adminJson: mocks.adminJson };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");

import { AdminApiError } from "@/lib/admin-fetch";
import { cashErrorKey, countIsValid, countTotal, countsOf, whatsappLink } from "@/components/admin/cash/cash-api";
import { CashCloseSection } from "@/components/admin/cash/CashCloseSection";
import { CashMovementForm } from "@/components/admin/cash/CashMovementForm";
import { CashPeriodSummary } from "@/components/admin/cash/CashPeriodSummary";
import { CashClosesTable } from "@/components/admin/cash/history/CashClosesTable";

const people = [{ id: "u-1", full_name: "Owner", role: "admin" }];
const count = (counted: number, expected: number) => ({
  id: "c-1", counted_amount: counted, expected_amount: expected, difference: counted - expected, created_at: "2026-12-14T10:00:00Z",
});

// Braces: a function returned from beforeEach runs as its teardown, and mockReset returns the mock itself.
beforeEach(() => { mocks.adminJson.mockReset(); });
afterEach(cleanup);

describe("count arithmetic", () => {
  it("adds notes and coins in qəpik, so 0.05 and 0.03 never drift", () => {
    const draft = { "20": "2", "0.05": "3", "0.03": "1", "0.01": "" };
    expect(countsOf(draft)).toEqual({ "20": 2, "0.05": 3, "0.03": 1 });
    expect(countTotal(draft)).toBe(40.18);
  });
  it("refuses a part count or one over the database's limit", () => {
    expect(countIsValid({ "1": "1.5" })).toBe(false);
    expect(countIsValid({ "1": "100001" })).toBe(false);
    expect(countIsValid({ "1": "100000", "5": "" })).toBe(true);
  });
  it("explains a database code, and falls back to the general error", () => {
    expect(cashErrorKey(new AdminApiError("x", 409, { code: "ST123" }))).toBe("Admin.Cash.errCountAgain");
    expect(cashErrorKey(new AdminApiError("x", 403))).toBe("Admin.Cash.errNotAllowed");
    expect(cashErrorKey(new Error("x"))).toBe("Admin.Common.error");
  });
});

describe("the courier's WhatsApp receipt", () => {
  it("reads Azerbaijani numbers in their usual forms and gives up on the rest", () => {
    expect(whatsappLink("+994 50 111 22 33", "a b")).toBe("https://wa.me/994501112233?text=a%20b");
    expect(whatsappLink("050 111 22 33", "x")).toBe("https://wa.me/994501112233?text=x");
    expect(whatsappLink("501112233", "x")).toBe("https://wa.me/994501112233?text=x");
    expect(whatsappLink("12", "x")).toBeNull();
    expect(whatsappLink(null, "x")).toBeNull();
  });
});

describe("closing the box", () => {
  it("asks for a second count before a difference can be closed", () => {
    render(React.createElement(CashCloseSection, { periodId: "p-1", last: count(90, 100), countsInPeriod: 1, people, onClosed: vi.fn() }));
    fireEvent.change(screen.getByLabelText("Admin.Cash.reasonLabel"), { target: { value: "short" } });
    expect((screen.getByRole("button", { name: "Admin.Cash.closeButton" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("needs the reason after the second count, and who took the rest when less stays", async () => {
    const onClosed = vi.fn();
    mocks.adminJson.mockResolvedValue({ needs_owner: true });
    render(React.createElement(CashCloseSection, { periodId: "p-1", last: count(90, 100), countsInPeriod: 2, people, onClosed }));
    const button = () => screen.getByRole("button", { name: "Admin.Cash.closeButton" }) as HTMLButtonElement;
    expect(button().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Admin.Cash.reasonLabel"), { target: { value: "short" } });
    fireEvent.change(screen.getByLabelText("Admin.Cash.keptLabel"), { target: { value: "50" } });
    expect(button().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Admin.Cash.takenByLabel"), { target: { value: "u-1" } });
    fireEvent.click(button());
    await waitFor(() => expect(onClosed).toHaveBeenCalledWith({ tone: "warning", text: "Admin.Cash.closedWaits" }));
    const body = JSON.parse(mocks.adminJson.mock.calls[0][1].body);
    expect(body).toEqual({ period_close_id: "p-1", kept_amount: 50, taken_by: "u-1", reason: "short" });
  });
});

describe("a cash movement", () => {
  it("resends with the same key after a lost answer, and a changed amount gets a new key", async () => {
    mocks.adminJson.mockRejectedValue(new AdminApiError("lost", 503));
    render(React.createElement(CashMovementForm, { people, onSaved: vi.fn() }));
    fireEvent.change(screen.getByLabelText("Admin.Cash.amountLabel"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Admin.Cash.personLabel"), { target: { value: "u-1" } });
    fireEvent.change(screen.getByLabelText("Admin.Cash.movementReason"), { target: { value: "change" } });
    const save = screen.getByRole("button", { name: "Admin.Cash.saveMovement" });
    fireEvent.click(save);
    await waitFor(() => { if (mocks.adminJson.mock.calls.length < 1) throw new Error("waiting"); });
    await waitFor(() => { if ((save as HTMLButtonElement).disabled) throw new Error("waiting"); });
    fireEvent.click(save);
    await waitFor(() => { if (mocks.adminJson.mock.calls.length < 2) throw new Error("waiting"); });
    const key = (i: number) => JSON.parse(mocks.adminJson.mock.calls[i][1].body).client_key;
    expect(key(1)).toBe(key(0));
    await waitFor(() => { if ((save as HTMLButtonElement).disabled) throw new Error("waiting"); });
    fireEvent.change(screen.getByLabelText("Admin.Cash.amountLabel"), { target: { value: "12" } });
    fireEvent.click(save);
    await waitFor(() => { if (mocks.adminJson.mock.calls.length < 3) throw new Error("waiting"); });
    expect(key(2)).not.toBe(key(0));
  });
});

describe("the period summary", () => {
  it("draws nothing for a seller, whose state carries no expected cash", () => {
    const { container } = render(React.createElement(CashPeriodSummary, { state: { started: true, role: "staff" } }));
    expect(container.textContent).toBe("");
  });
});

describe("the owner's approval of a close", () => {
  it("shows the first count a recount changed and sends the optional note", async () => {
    const close = {
      id: "cl-1", kind: "close", closed_at: "2026-12-14T18:00:00Z", expected_amount: 95, counted_amount: 95, difference: 0,
      first_difference: -10, kept_amount: 95, taken_out_amount: 0, reason: null, needs_owner: true, approved_at: null,
      closed_by_user: { full_name: "Seller" }, taken_by_user: null,
    };
    mocks.adminJson.mockImplementation((url: string) =>
      Promise.resolve(url.includes("/approve") ? { id: "cl-1" } : { items: [close] }));
    render(React.createElement(CashClosesTable));
    fireEvent.click(await screen.findByRole("button", { name: "Admin.Cash.approve" }));
    expect(screen.getByText("-10.00", { exact: false })).toBeTruthy();
    const confirm = screen.getByRole("button", { name: "Admin.Common.confirm" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(false);
    fireEvent.change(screen.getByLabelText("Admin.Cash.notePrompt"), { target: { value: "seen" } });
    fireEvent.click(confirm);
    await waitFor(() => expect(mocks.adminJson.mock.calls.some((c) => String(c[0]).includes("/approve"))).toBe(true));
    const call = mocks.adminJson.mock.calls.find((c) => String(c[0]).includes("/approve"))!;
    expect(JSON.parse(call[1].body)).toEqual({ note: "seen" });
  });
});
