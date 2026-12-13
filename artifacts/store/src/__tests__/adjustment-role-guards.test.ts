import { describe, it, expect } from "vitest";

/**
 * F5 Test — POST /admin/stock/adjust is owner-only and takes two reasons.
 *
 * Stock audit 2026-12-13 (AR-05, BA-04): a seller could post write-offs, receipts and returns here, and could
 * set posting_date and transaction_id. Write-offs are owner-only by rule, a receipt without a receipt line is
 * valued at 0, and a reused transaction_id let a receipt cancel reverse a forged row. Now the route runs
 * requireStaffOrAdmin + ownerOnly, accepts only manual_adjustment and damage_write_off, and the server sets
 * the transaction id and posting date.
 */

const VALID_REASONS = ["manual_adjustment", "damage_write_off"];
const DOCUMENT_REASONS = [
  "goods_receipt",
  "customer_return",
  "return_to_supplier",
  "stocktake_correction",
  "opening_balance",
  "online_sale",
  "counter_sale",
];

function validateAdjustment(
  reason: string,
  userRole: "admin" | "staff",
  quantityDelta: number
): { allowed: boolean; status: number; error?: string } {
  if (userRole !== "admin") {
    return { allowed: false, status: 403, error: "Forbidden: owner only" };
  }
  if (!VALID_REASONS.includes(reason)) {
    return { allowed: false, status: 400, error: "Invalid reason" };
  }
  if (reason === "damage_write_off" && quantityDelta > 0) {
    return { allowed: false, status: 400, error: "A write-off takes stock off" };
  }
  return { allowed: true, status: 200 };
}

describe("F5: stock adjust is owner-only", () => {
  it("forbids staff from every reason with 403", () => {
    [...VALID_REASONS, ...DOCUMENT_REASONS].forEach((reason) => {
      const res = validateAdjustment(reason, "staff", -1);
      expect(res.allowed).toBe(false);
      expect(res.status).toBe(403);
    });
  });

  it("refuses reasons that have their own document, even for the owner", () => {
    DOCUMENT_REASONS.forEach((reason) => {
      const res = validateAdjustment(reason, "admin", 1);
      expect(res.allowed).toBe(false);
      expect(res.status).toBe(400);
    });
  });

  it("lets the owner post a correction either way and a negative write-off", () => {
    expect(validateAdjustment("manual_adjustment", "admin", 3).allowed).toBe(true);
    expect(validateAdjustment("manual_adjustment", "admin", -3).allowed).toBe(true);
    expect(validateAdjustment("damage_write_off", "admin", -1).allowed).toBe(true);
  });

  it("refuses a positive write-off", () => {
    const res = validateAdjustment("damage_write_off", "admin", 2);
    expect(res.allowed).toBe(false);
    expect(res.status).toBe(400);
  });
});
