// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ adminJson: vi.fn() }));

vi.mock("@/lib/admin-fetch", async () => {
  const actual = await vi.importActual<typeof import("@/lib/admin-fetch")>("@/lib/admin-fetch");
  return { ...actual, adminJson: mocks.adminJson };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");

import BankSettingsSection from "@/pages/admin/settings/BankSettingsSection";
import { AdminApiError } from "@/lib/admin-fetch";
import {
  groupChannelsByTerminal,
  paymentChannelErrorKey,
  validateInstallmentRows,
  validateRateInputs,
  type PaymentChannel,
} from "@/pages/admin/settings/bank/bank-channels-api";

const POS_1: PaymentChannel = { id: "pos-1", kind: "pos", label: "Kassa terminalı", bank_name: "Kapital Bank", term_months: null, pos_channel_id: null, refund_returns_commission: false, markup_pct: 0, active: true, created_at: "2026-12-22T09:00:00Z", rate_set: true, current_pct: 1.8, current_fixed_fee: 0, rate_updated_at: "2026-12-22T09:00:00Z" };
const POS_NORATE: PaymentChannel = { id: "pos-2", kind: "pos", label: "Kuryer", bank_name: "ABB", term_months: null, pos_channel_id: null, refund_returns_commission: true, markup_pct: 0, active: true, created_at: "2026-12-22T09:05:00Z", rate_set: false, current_pct: null, current_fixed_fee: null, rate_updated_at: null };
const PLAN_6: PaymentChannel = { id: "plan-6", kind: "installment", label: "BirKart", bank_name: "Kapital Bank", term_months: 6, pos_channel_id: "pos-1", refund_returns_commission: false, markup_pct: 5, active: true, created_at: "2026-12-22T09:10:00Z", rate_set: true, current_pct: 7.5, current_fixed_fee: 0.2, rate_updated_at: "2026-12-22T09:10:00Z" };

beforeEach(() => { mocks.adminJson.mockReset(); });
afterEach(cleanup);

describe("bank channels validation & grouping", () => {
  it("enforces POS 0–10%, installment 0–30%, fixed fee requires pct when pct empty", () => {
    expect(validateRateInputs("10.01", "0", "pos", true).pct).toBe("Admin.Money.errRate");
    const validInst = validateRateInputs("25", "0.5", "installment", true);
    expect(validInst.pct).toBeUndefined();
    expect(validInst.fixed).toBeUndefined();
    expect(validInst).toMatchObject({ parsedPct: 25, parsedFixed: 0.5 });
    expect(validateRateInputs("", "0.5", "pos", true).fixed).toBe("Admin.Money.errFixedRequiresPct");
    const emptyOk = validateRateInputs("", "0", "pos", true);
    expect(emptyOk.pct).toBeUndefined();
    expect(emptyOk.fixed).toBeUndefined();
    expect(emptyOk).toMatchObject({ parsedPct: null, parsedFixed: 0 });
  });

  it("rejects duplicate and out-of-range terms in U1 multi-term rows", () => {
    const errs = validateInstallmentRows([
      { key: "1", term_months: "6", pct: "5", fixed_fee: "0", markup_pct: "0" },
      { key: "2", term_months: "6", pct: "8", fixed_fee: "0", markup_pct: "60" },
      { key: "3", term_months: "0", pct: "31", fixed_fee: "0", markup_pct: "0" },
    ]);
    expect(errs["1"]).toBeUndefined();
    expect(errs["2"]).toEqual({ term: "Admin.Money.errDuplicateTerm", markup: "Admin.Money.errMarkup" });
    expect(errs["3"]).toEqual({ term: "Admin.Money.errTermMonths", pct: "Admin.Money.errPctInstallment" });
  });

  it("groups installment plans under their linked POS terminal and maps ST177 to general range key", () => {
    const groups = groupChannelsByTerminal([POS_1, POS_NORATE, PLAN_6]);
    expect(groups).toHaveLength(2);
    expect(groups[0].planGroups).toEqual([{ label: "BirKart", plans: [PLAN_6] }]);
    expect(groups[1].planGroups).toEqual([]);
    expect(paymentChannelErrorKey(new AdminApiError("invalid", 400, { code: "ST177" }))).toBe("Admin.Money.errChannelRateRange");
  });
});

describe("BankSettingsSection (#407 PR 3)", () => {
  it("shows missing-rate warning and grouped plans, and asks confirmation before turning off POS with active plans", async () => {
    mocks.adminJson.mockResolvedValue({ owner: true, installment_default_months: 6, channels: [POS_1, POS_NORATE, PLAN_6] });
    render(React.createElement(BankSettingsSection));

    await screen.findByText("Kapital Bank");
    expect(screen.getByText("Admin.Money.missingRatesNotice")).toBeTruthy();
    expect(screen.getByText("BirKart")).toBeTruthy();
    expect(screen.getByText("Admin.Money.rateNotSet")).toBeTruthy();

    mocks.adminJson.mockResolvedValueOnce({ ...POS_1, active: false, deactivated_plans_count: 1 });
    mocks.adminJson.mockResolvedValueOnce({ owner: true, installment_default_months: 6, channels: [{ ...POS_1, active: false }, POS_NORATE, { ...PLAN_6, active: false }] });

    fireEvent.click(screen.getByRole("switch", { name: "Kapital Bank Admin.Money.channelActive" }));
    expect(screen.getByText("Admin.Money.deactivateTerminalTitle")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Admin.Money.deactivateConfirm" }));

    await waitFor(() => expect(mocks.adminJson).toHaveBeenCalledWith(
      "/api/admin/payment-channels/pos-1",
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ active: false }) }),
    ));
  });

  it("U1 multi-term form creates all terms in one POST and shows BR-4 legality warning when markup > 0", async () => {
    mocks.adminJson
      .mockResolvedValueOnce({ owner: true, installment_default_months: null, channels: [POS_1] })
      .mockResolvedValueOnce({ channels: [PLAN_6] })
      .mockResolvedValueOnce({ owner: true, installment_default_months: null, channels: [POS_1, PLAN_6] });

    render(React.createElement(BankSettingsSection));
    await screen.findByText("Kapital Bank");

    fireEvent.click(screen.getByRole("button", { name: "Admin.Money.addInstallment" }));
    fireEvent.change(screen.getByPlaceholderText("Admin.Money.planCardNamePlaceholder"), { target: { value: "BirKart" } });
    // Quick-add buttons are [3, 6, 12, 18]; index 1 adds 6 months.
    fireEvent.click(screen.getAllByRole("button", { name: "Admin.Money.quickAddTerm" })[1]);

    expect(screen.queryByText("Admin.Money.markupLegalityWarning")).toBeNull();
    const markupInputs = screen.getAllByLabelText("Admin.Money.markupLabel");
    fireEvent.change(markupInputs[0], { target: { value: "5" } });
    expect(screen.getByText("Admin.Money.markupLegalityWarning")).toBeTruthy();

    const pctInputs = screen.getAllByLabelText("Admin.Money.pctLabel");
    fireEvent.change(pctInputs[0], { target: { value: "4.5" } });
    fireEvent.change(pctInputs[1], { target: { value: "7.5" } });

    fireEvent.click(screen.getByRole("button", { name: "Admin.Money.savePlansCount" }));

    await waitFor(() => expect(mocks.adminJson).toHaveBeenCalledWith(
      "/api/admin/payment-channels",
      expect.objectContaining({ method: "POST" }),
    ));
    const postCall = mocks.adminJson.mock.calls.find((c) => c[0] === "/api/admin/payment-channels" && c[1]?.method === "POST");
    const sent = JSON.parse(postCall![1].body);
    expect(sent).toMatchObject({
      kind: "installment", pos_channel_id: "pos-1", label: "BirKart", bank_name: "Kapital Bank",
      plans: [{ term_months: 3, pct: 4.5, fixed_fee: 0, markup_pct: 5 }, { term_months: 6, pct: 7.5, fixed_fee: 0, markup_pct: 0 }],
    });
  });

  it("saves store default installment limit via PUT /admin/payment-channels/settings", async () => {
    mocks.adminJson
      .mockResolvedValueOnce({ owner: true, installment_default_months: null, channels: [POS_1] })
      .mockResolvedValueOnce({ installment_default_months: 12 });
    render(React.createElement(BankSettingsSection));
    await screen.findByText("Kapital Bank");
    fireEvent.click(screen.getByRole("radio", { name: "Admin.Money.defaultInstallmentMax" }));
    fireEvent.change(screen.getByLabelText(/^Admin\.Money\.defaultInstallmentMonthsLabel/), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.Money.defaultInstallmentSave" }));
    await waitFor(() => expect(mocks.adminJson).toHaveBeenCalledWith(
      "/api/admin/payment-channels/settings",
      expect.objectContaining({ method: "PUT", body: JSON.stringify({ installment_default_months: 12 }) }),
    ));
  });

  it("appends a rate via RateEditorSheet and displays old → new rows in RateHistorySheet", async () => {
    let rated = false;
    mocks.adminJson.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/admin/payment-channels" && (!init || !init.method)) {
        return { owner: true, installment_default_months: null, channels: [rated ? { ...POS_NORATE, rate_set: true, current_pct: 0, current_fixed_fee: 0 } : POS_NORATE] };
      }
      if (url === "/api/admin/payment-channels/pos-2/rates" && init?.method === "POST") { rated = true; return { id: "r-new", pct: 0, fixed_fee: 0 }; }
      if (url === "/api/admin/payment-channels/pos-2/rates") {
        return { channel_id: "pos-2", items: [{ id: "r-2", pct: 1.5, fixed_fee: 0, prev_pct: 0, prev_fixed_fee: 0, created_by: "u-1", actor_name: "Ilkin", created_at: "2026-12-22T12:00:00Z" }] };
      }
      throw new Error(`Unexpected call: ${url}`);
    });

    render(React.createElement(BankSettingsSection));
    await screen.findByText("ABB");

    fireEvent.click(screen.getByRole("button", { name: "Admin.Money.setRate" }));
    fireEvent.change(screen.getByLabelText(/^Admin\.Money\.pctLabel/), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.Money.saveRate" }));

    await waitFor(() => expect(mocks.adminJson).toHaveBeenCalledWith(
      "/api/admin/payment-channels/pos-2/rates",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ pct: 0, fixed_fee: 0 }) }),
    ));
    await screen.findByText("Admin.Money.rateSaved");

    fireEvent.click(screen.getByRole("button", { name: "Admin.Money.rateHistory" }));
    await screen.findByText("0% → 1.50%");
    expect(screen.getByText("Ilkin")).toBeTruthy();
  });

  it("confirms cascade deactivation in PosTerminalSheet and shows owner-only notice when owner=false", async () => {
    mocks.adminJson.mockResolvedValueOnce({ owner: true, installment_default_months: null, channels: [POS_1, PLAN_6] });
    render(React.createElement(BankSettingsSection));
    await screen.findByText("Kapital Bank");
    fireEvent.click(screen.getByRole("button", { name: "Admin.Money.editChannel: Kassa terminalı" }));
    fireEvent.click(screen.getByRole("switch", { name: "Admin.Money.channelActive" }));
    fireEvent.click(screen.getByRole("button", { name: "Admin.Common.save" }));
    expect(screen.getByText("Admin.Money.deactivateTerminalTitle")).toBeTruthy();
    expect(mocks.adminJson).toHaveBeenCalledTimes(1);
    cleanup();
    mocks.adminJson.mockResolvedValueOnce({ owner: false, channels: [POS_1] });
    render(React.createElement(BankSettingsSection));
    await screen.findByText("Admin.Money.errNotAllowed");
    expect(screen.queryByText("Admin.Money.rateNotSet")).toBeNull();
  });
});
