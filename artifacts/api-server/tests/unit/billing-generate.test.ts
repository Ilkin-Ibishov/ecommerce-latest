import { describe, it, expect } from "vitest";
import { computeNextInvoice, type InvoiceGenerationInput } from "../../src/lib/billing/generate";

const baseInput: InvoiceGenerationInput = {
  storeCreatedAt: "2024-01-01",
  trialDays: 14,
  billingAnchor: null,
  billingInterval: "monthly",
  dueDays: 14,
  planPrice: 99.0,
  existingInvoicePeriods: [],
  now: "2024-02-01",
};

describe("computeNextInvoice (edge cases & intervals)", () => {
  it("uses provided billingAnchor over computed trial end", () => {
    const result = computeNextInvoice({ ...baseInput, billingAnchor: "2024-01-10", now: "2024-01-20" });
    expect(result.generate).toBe(true);
    if (result.generate) {
      expect(result.invoice.period_start).toBe("2024-01-10");
      expect(result.invoice.period_end).toBe("2024-02-10");
    }
  });

  it("computes consecutive periods from anchor without month-length drift", () => {
    const result = computeNextInvoice({
      ...baseInput,
      storeCreatedAt: "2024-01-17",
      billingAnchor: "2024-01-31",
      existingInvoicePeriods: [{ period_start: "2024-01-31", period_end: "2024-02-29" }],
      now: "2024-03-05",
    });
    expect(result.generate).toBe(true);
    if (result.generate) {
      expect(result.invoice.period_start).toBe("2024-02-29");
      expect(result.invoice.period_end).toBe("2024-03-31");
    }
  });

  it("generates yearly intervals from anchor", () => {
    const result = computeNextInvoice({
      ...baseInput,
      billingAnchor: "2024-01-15",
      billingInterval: "yearly",
      existingInvoicePeriods: [{ period_start: "2024-01-15", period_end: "2025-01-15" }],
      now: "2025-02-01",
    });
    expect(result.generate).toBe(true);
    if (result.generate) {
      expect(result.invoice.period_start).toBe("2025-01-15");
      expect(result.invoice.period_end).toBe("2026-01-15");
    }
  });

  it("returns no_pending_period when up to date, and fills earlier period gaps", () => {
    expect(
      computeNextInvoice({
        ...baseInput,
        billingAnchor: "2024-01-15",
        existingInvoicePeriods: [{ period_start: "2024-01-15", period_end: "2024-02-15" }],
        now: "2024-02-10",
      }),
    ).toEqual({ generate: false, reason: "no_pending_period" });

    const gap = computeNextInvoice({
      ...baseInput,
      billingAnchor: "2024-01-15",
      existingInvoicePeriods: [
        { period_start: "2024-01-15", period_end: "2024-02-15" },
        { period_start: "2024-03-15", period_end: "2024-04-15" },
      ],
      now: "2024-04-01",
    });
    expect(gap.generate).toBe(true);
    if (gap.generate) {
      expect(gap.invoice.period_start).toBe("2024-02-15");
      expect(gap.invoice.period_end).toBe("2024-03-15");
    }
  });

  it("handles zero trial days", () => {
    const result = computeNextInvoice({ ...baseInput, trialDays: 0, now: "2024-01-05" });
    expect(result.generate).toBe(true);
    if (result.generate) {
      expect(result.invoice.billing_anchor).toBe("2024-01-01");
      expect(result.invoice.period_start).toBe("2024-01-01");
    }
  });
});
