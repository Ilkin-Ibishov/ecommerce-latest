// Pins the stocktake body rules after they moved onto the generated zod bodies (#139).
import { it, expect } from "vitest";
import {
  createStocktakeSchema,
  updateStocktakeSchema,
  resolveConflictSchema,
  openingCostsSchema,
} from "../../src/routes/admin/stocktakes-shared";
import { addStocktakeLineSchema, updateStocktakeLineSchema } from "../../src/routes/admin/stocktake-lines";

const UUID = "8f14e45f-ceea-4670-8f0a-1f1c1f1c1f1c";

it("create requires a non-blank trimmed title", () => {
  expect(createStocktakeSchema.safeParse({ title: "   " }).success).toBe(false);
  expect(createStocktakeSchema.parse({ title: "  Q1 " }).title).toBe("Q1");
});

it("update keeps title optional but non-empty when sent", () => {
  expect(updateStocktakeSchema.safeParse({ notes: "x" }).success).toBe(true);
  expect(updateStocktakeSchema.safeParse({ title: "" }).success).toBe(false);
});

it("resolve requires uuid variant and accepts a body without resolved_quantity", () => {
  expect(resolveConflictSchema.safeParse({ variant_id: "nope", resolution_type: "sum" }).success).toBe(false);
  expect(resolveConflictSchema.safeParse({ variant_id: UUID, resolution_type: "sum" }).success).toBe(true);
});

it("opening costs require uuid and non-negative finite cost", () => {
  expect(openingCostsSchema.safeParse({ costs: [{ variant_id: UUID, opening_unit_cost: -1 }] }).success).toBe(false);
  expect(openingCostsSchema.safeParse({ costs: [{ variant_id: UUID, opening_unit_cost: 2.5 }] }).success).toBe(true);
});

it("line add/update reject NaN, Infinity and negative counts", () => {
  expect(addStocktakeLineSchema.safeParse({ variant_id: UUID, counted_quantity: Number.NaN }).success).toBe(false);
  expect(addStocktakeLineSchema.safeParse({ variant_id: UUID, counted_quantity: Infinity }).success).toBe(false);
  expect(updateStocktakeLineSchema.safeParse({ counted_quantity: -1 }).success).toBe(false);
  expect(updateStocktakeLineSchema.safeParse({ counted_quantity: 3 }).success).toBe(true);
});
