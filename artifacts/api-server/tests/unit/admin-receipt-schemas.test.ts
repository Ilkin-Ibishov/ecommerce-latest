// Pins the goods receipt and receipt-line body rules after they moved onto the generated zod bodies (#139).
import { it, expect } from "vitest";
import { CreateGoodsReceiptBody, UpdateGoodsReceiptLineBody, AddGoodsReceiptLineBody } from "@workspace/api-zod";

const variant = "11111111-1111-4111-8111-111111111111";

it("line add: quantity must be positive, variant must be a uuid", () => {
  expect(AddGoodsReceiptLineBody.safeParse({ variant_id: variant, quantity: 2 }).success).toBe(true);
  expect(AddGoodsReceiptLineBody.safeParse({ variant_id: variant, quantity: 0 }).success).toBe(false);
  expect(AddGoodsReceiptLineBody.safeParse({ variant_id: "not-a-uuid", quantity: 1 }).success).toBe(false);
  expect(AddGoodsReceiptLineBody.safeParse({ variant_id: variant, quantity: 1, unit_cost: -1 }).success).toBe(false);
});

it("line update: unit_cost cannot be null", () => {
  expect(UpdateGoodsReceiptLineBody.safeParse({ unit_cost: null }).success).toBe(false);
  expect(UpdateGoodsReceiptLineBody.safeParse({ unit_cost: 3.5 }).success).toBe(true);
});

it("receipt create: additional costs cannot be negative, posting date may be null", () => {
  expect(CreateGoodsReceiptBody.safeParse({ additional_costs: -1 }).success).toBe(false);
  expect(CreateGoodsReceiptBody.safeParse({ posting_date: null }).success).toBe(true);
});
