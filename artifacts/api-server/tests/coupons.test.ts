import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { cleanupTestCoupon } from "./helpers/cleanup.js";

const BASE_URL = process.env.API_URL || "http://localhost:5000";

const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  global: { headers: { "x-store-id": "00000000-0000-4000-8000-000000000001" } },
  auth: { autoRefreshToken: false, persistSession: false },
});

const suffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
const VALID_CODE = `TEST_10PCT_${suffix}`;
const EXPIRED_CODE = `TEST_EXPIRED_${suffix}`;
const MISSING_CODE = `TEST_NONEXISTENT_${suffix}`;
const testCouponIds: string[] = [];

describe("Coupons Integration Tests", () => {
  beforeAll(async () => {
    const { data: pctCoupon, error: pctError } = await admin
      .from("coupons")
      .insert({
        code: VALID_CODE,
        description: "10% off test coupon",
        discount_type: "percentage",
        discount_value: 10,
        is_active: true,
        min_order_amount: null,
        max_uses: null,
        used_count: 0,
        expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      })
      .select("id")
      .single();

    if (pctError || !pctCoupon) {
      throw new Error(`Failed to insert ${VALID_CODE} coupon: ${pctError?.message}`);
    }
    testCouponIds.push(pctCoupon.id);

    const { data: expiredCoupon, error: expiredError } = await admin
      .from("coupons")
      .insert({
        code: EXPIRED_CODE,
        description: "Expired test coupon",
        discount_type: "fixed",
        discount_value: 5,
        is_active: true,
        used_count: 0,
        expires_at: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
      })
      .select("id")
      .single();

    if (expiredError || !expiredCoupon) {
      throw new Error(`Failed to insert ${EXPIRED_CODE} coupon: ${expiredError?.message}`);
    }
    testCouponIds.push(expiredCoupon.id);
  });

  afterAll(async () => {
    for (const id of testCouponIds) {
      await cleanupTestCoupon(id);
    }
  });

  it("should return discount info when applying a valid coupon code", async () => {
    const res = await fetch(`${BASE_URL}/api/coupons/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: VALID_CODE, subtotal: 100 }),
    });

    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body).toHaveProperty("code", VALID_CODE);
    expect(body).toHaveProperty("discount_type", "percentage");
    expect(body).toHaveProperty("discount_value", 10);
    expect(body).toHaveProperty("discount_amount");
    expect(body.discount_amount).toBeGreaterThan(0);
  });

  it("should return the correct discount amount for a percentage coupon", async () => {
    const res = await fetch(`${BASE_URL}/api/coupons/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: VALID_CODE, subtotal: 200 }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.discount_amount).toBe(20);
  });

  it("should return an error for an invalid coupon code", async () => {
    const res = await fetch(`${BASE_URL}/api/coupons/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: MISSING_CODE, subtotal: 100 }),
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body).toHaveProperty("error");
    expect(body.error).toMatch(/invalid|expired/i);
  });

  it("should return an error for an expired coupon code", async () => {
    const res = await fetch(`${BASE_URL}/api/coupons/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: EXPIRED_CODE, subtotal: 100 }),
    });

    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
    const body = await res.json();
    expect(body).toHaveProperty("error");
  });
});
