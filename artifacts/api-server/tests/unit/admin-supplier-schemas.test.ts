// Pins the supplier body rules after they moved onto the generated zod bodies (#139).
// The partial update must not default is_active: a PATCH without it must leave the flag alone.
import { it, expect } from "vitest";
import { UpdateSupplierBody, CreateSupplierBody } from "@workspace/api-zod";

it("update body does not default is_active", () => {
  const parsed = UpdateSupplierBody.parse({ contact_info: "x" });
  expect("is_active" in parsed).toBe(false);
});

it("create body keeps the name required and defaults is_active to true", () => {
  expect(CreateSupplierBody.safeParse({ contact_info: "x" }).success).toBe(false);
  expect(CreateSupplierBody.parse({ name: "Acme" }).is_active).toBe(true);
});
