// Pins the remaining admin body rules (coupons, banners, brands, comments, settings, WhatsApp test)
// after they moved onto the generated zod bodies (#139).
import { it, expect } from "vitest";
import {
  CreateCouponSchema,
  UpdateCouponSchema,
  CreateBannerSchema,
  CreateBrandSchema,
  UpdateBrandSchema,
  ReorderBrandsSchema,
  UpdateCommentSchema,
  UpdateStoreSettingsSchema,
  WhatsappTestSchema,
} from "../../src/routes/admin/schemas";

const UUID_A = "8f14e45f-ceea-4670-8f0a-1f1c1f1c1f1a";
const UUID_B = "8f14e45f-ceea-4670-8f0a-1f1c1f1c1f1b";

it("coupon create trims and requires a code; update may omit everything", () => {
  const base = { discount_type: "percentage", discount_value: 10 };
  expect(CreateCouponSchema.safeParse({ ...base, code: "   " }).success).toBe(false);
  expect(CreateCouponSchema.parse({ ...base, code: " save10 " }).code).toBe("save10");
  expect(UpdateCouponSchema.safeParse({}).success).toBe(true);
  expect(UpdateCouponSchema.safeParse({ code: "" }).success).toBe(false);
});

it("banner title is required", () => {
  expect(CreateBannerSchema.safeParse({ subtitle: "x" }).success).toBe(false);
  expect(CreateBannerSchema.safeParse({ title: "Sale" }).success).toBe(true);
});

it("brand logo must be an svg data URI or https URL", () => {
  const ok = { name: "Acme", logo_url: "https://example.com/a.svg" };
  expect(CreateBrandSchema.safeParse(ok).success).toBe(true);
  expect(CreateBrandSchema.safeParse({ ...ok, logo_url: "http://example.com/a.svg" }).success).toBe(false);
  expect(UpdateBrandSchema.safeParse({ sort_order: 1000 }).success).toBe(false);
  expect(UpdateBrandSchema.safeParse({}).success).toBe(true);
});

it("reorder rejects duplicate ids", () => {
  expect(ReorderBrandsSchema.safeParse({ ids: [UUID_A, UUID_A] }).success).toBe(false);
  expect(ReorderBrandsSchema.safeParse({ ids: [UUID_A, UUID_B] }).success).toBe(true);
});

it("comment approval is a boolean", () => {
  expect(UpdateCommentSchema.safeParse({ approved: "yes" }).success).toBe(false);
  expect(UpdateCommentSchema.safeParse({ approved: true }).success).toBe(true);
});

it("store settings are strict, non-empty and positive-integer strings", () => {
  expect(UpdateStoreSettingsSchema.safeParse({}).success).toBe(false);
  expect(UpdateStoreSettingsSchema.safeParse({ unknown_key: "1" }).success).toBe(false);
  expect(UpdateStoreSettingsSchema.safeParse({ low_stock_threshold: "0" }).success).toBe(false);
  expect(UpdateStoreSettingsSchema.safeParse({ low_stock_threshold: "5" }).success).toBe(true);
});

it("gift store settings accept true and false strings, refuse yes, and still refuse unknown keys (#819)", () => {
  for (const key of ["recipient_orders_enabled", "recipient_pays_enabled"] as const) {
    expect(UpdateStoreSettingsSchema.safeParse({ [key]: "true" }).success).toBe(true);
    expect(UpdateStoreSettingsSchema.safeParse({ [key]: "false" }).success).toBe(true);
    expect(UpdateStoreSettingsSchema.safeParse({ [key]: "yes" }).success).toBe(false);
  }
  expect(UpdateStoreSettingsSchema.safeParse({ recipient_orders_enabled: "true", unknown_key: "true" }).success).toBe(false);
});

it("the gift packaging setting takes a product id or empty for none (#913)", () => {
  expect(UpdateStoreSettingsSchema.safeParse({ recipient_wrap_product_id: "0f8fad5b-d9cb-469f-a165-70867728950e" }).success).toBe(true);
  expect(UpdateStoreSettingsSchema.safeParse({ recipient_wrap_product_id: "" }).success).toBe(true);
  expect(UpdateStoreSettingsSchema.safeParse({ recipient_wrap_product_id: "box" }).success).toBe(false);
});

it("whatsapp test phone is trimmed and required", () => {
  expect(WhatsappTestSchema.safeParse({ phone: "  " }).success).toBe(false);
  expect(WhatsappTestSchema.parse({ phone: " +994501234567 " }).phone).toBe("+994501234567");
});
