// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { cleanup } from "@testing-library/react";
import {
  buildCustomerSentence,
  formatReceiptPaymentLabel,
  groupInstallmentCards,
  installmentEligibility,
  loadLastTerminalId,
  saveLastTerminalId,
  type TillChannel,
} from "@/components/admin/counter/payment-channels-till";
import { counterSaleErrorKey } from "@/components/admin/counter/counterSaleError";
import type { CartLine } from "@/components/admin/counter/types";

const POS_1: TillChannel = { id: "pos-1", kind: "pos", label: "Kassa", bank_name: "Kapital Bank", term_months: null, pos_channel_id: null, active: true };
const POS_2: TillChannel = { id: "pos-2", kind: "pos", label: "Kuryer", bank_name: "ABB", term_months: null, pos_channel_id: null, active: true };
const BIR_6: TillChannel = { id: "b-6", kind: "installment", label: "BirKart", bank_name: "Kapital Bank", term_months: 6, pos_channel_id: "pos-1", active: true };
const BIR_3: TillChannel = { id: "b-3", kind: "installment", label: "BirKart", bank_name: "Kapital Bank", term_months: 3, pos_channel_id: "pos-1", active: true };
const TAM_6: TillChannel = { id: "t-6", kind: "installment", label: "TamKart", bank_name: "ABB", term_months: 6, pos_channel_id: "pos-2", active: true };

const mkLine = (title: string, price: number, qty: number, limit: number | null): CartLine => ({
  key: title, variant_id: title, title, options: "", quantity: qty, unit_price: price, list_price: price,
  on_hand: 10, available: 10, reserved_quantity: 0, reservations: [], bundle_id: null, installment_max_months: limit,
});

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("till payment channels (#407 PR 4)", () => {
  it("U3: stores and restores the last-used POS terminal id per store on this device", () => {
    expect(loadLastTerminalId()).toBeNull();
    saveLastTerminalId(POS_2.id);
    expect(loadLastTerminalId()).toBe("pos-2");
  });

  it("groups installment cards strictly under their linked POS terminal, sorted by term", () => {
    const groups = groupInstallmentCards([BIR_6, TAM_6, BIR_3], POS_1.id);
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBe("BirKart");
    expect(groups[0].plans.map((p) => p.term_months)).toEqual([3, 6]);
  });

  it("BR-10 & U4: splits eligible and ineligible cart lines and builds the customer sentence", () => {
    const lines = [
      mkLine("Ətir dəsti", 189, 1, 6),
      mkLine("Şam", 23, 2, 6),
      mkLine("Hədiyyə qutusu", 25, 1, 0),
    ];
    const elig6 = installmentEligibility(lines, [189, 46, 25], 6);
    expect(elig6.eligibleCents).toBe(23500);
    expect(elig6.ineligibleCents).toBe(2500);
    expect(elig6.ineligibleTitles).toEqual(["Hədiyyə qutusu"]);

    // Already-net lines after owner_discount must NOT be discounted a second time.
    const eligNet = installmentEligibility([mkLine("Ətir dəsti", 100, 1, 6)], [80], 6);
    expect(eligNet.eligibleCents).toBe(8000);

    const elig12 = installmentEligibility(lines, [189, 46, 25], 12);
    expect(elig12.eligibleCents).toBe(0);

    const t = (k: string) =>
      k === "Admin.Counter.installmentCustomerScript"
        ? "Script: {items} -> {amount}"
        : k;
    expect(buildCustomerSentence(t, elig6.ineligibleTitles, 25)).toBe("Script: Hədiyyə qutusu -> 25.00 AZN");
  });

  it("formats receipt payment labels without commission percentages and maps ST206-ST208 errors", () => {
    const labels = { installment: "Taksit", card: "Kart", cash: "Nağd" };
    expect(formatReceiptPaymentLabel({ method: "installment", channel_label: "BirKart", term_months: 6 }, labels, "ay"))
      .toBe("Taksit · BirKart · 6 ay");
    expect(formatReceiptPaymentLabel({ method: "card" }, labels, "ay")).toBe("Kart");

    expect(counterSaleErrorKey(409, "ST206")).toBe("Admin.Counter.channelRequiredError");
    expect(counterSaleErrorKey(409, "ST207")).toBe("Admin.Counter.installmentNotEligibleError");
    expect(counterSaleErrorKey(409, "ST208")).toBe("Admin.Counter.channelUnavailableError");
  });
});
