// Pins the storefront checkout body rules after they moved onto the generated zod body (#139).
import { it, expect } from "vitest";
import { OrderBodySchema } from "../../src/routes/admin/schemas";

const UUID = "8f14e45f-ceea-4670-8f0a-1f1c1f1c1f1a";
const base = {
  items: [{ product_id: UUID, quantity: 2 }],
  customer_name: "Ali",
  customer_phone: "+994501234567",
  delivery_address: "Baku",
  displayed_total: 10,
};

it("accepts a valid checkout body", () => {
  expect(OrderBodySchema.safeParse(base).success).toBe(true);
});

it("rejects fractional, zero and oversized quantities", () => {
  const withQty = (quantity: number) => ({ ...base, items: [{ product_id: UUID, quantity }] });
  expect(OrderBodySchema.safeParse(withQty(1.5)).success).toBe(false);
  expect(OrderBodySchema.safeParse(withQty(0)).success).toBe(false);
  expect(OrderBodySchema.safeParse(withQty(100)).success).toBe(false);
});

it("rejects a non-uuid product id and a negative displayed total", () => {
  expect(OrderBodySchema.safeParse({ ...base, items: [{ product_id: "x", quantity: 1 }] }).success).toBe(false);
  expect(OrderBodySchema.safeParse({ ...base, displayed_total: -1 }).success).toBe(false);
});

it("takes optional address details of at most 100 characters each (#500)", () => {
  expect(OrderBodySchema.safeParse({ ...base, address_details: { building: "12A", floor: null } }).success).toBe(true);
  expect(OrderBodySchema.safeParse({ ...base, address_details: null }).success).toBe(true);
  expect(OrderBodySchema.safeParse({ ...base, address_details: { landmark: "a".repeat(101) } }).success).toBe(false);
});

it("takes an optional time answer, and no address for a pickup (#508)", () => {
  const slot_id = UUID;
  expect(OrderBodySchema.safeParse({ ...base, delivery_address: undefined }).success).toBe(true);
  expect(OrderBodySchema.safeParse({ ...base, delivery_time: { choice: "asap" } }).success).toBe(true);
  expect(OrderBodySchema.safeParse({ ...base, delivery_time: { choice: "date", date: "2026-12-31", slot_id } }).success).toBe(true);
  expect(OrderBodySchema.safeParse({ ...base, delivery_time: { choice: "later" } }).success).toBe(false);
  expect(OrderBodySchema.safeParse({ ...base, delivery_time: { choice: "date", date: "31.12.2026" } }).success).toBe(false);
  expect(OrderBodySchema.safeParse({ ...base, delivery_time: { choice: "date", date: "2026-12-31", slot_id: "x" } }).success).toBe(false);
});

it("takes an optional map pin inside Azerbaijan (#502)", () => {
  const pin = { lat: 40.4093, lng: 49.8671, source: "autocomplete", place_id: "ChIJ" };
  expect(OrderBodySchema.safeParse({ ...base, delivery_location: pin }).success).toBe(true);
  expect(OrderBodySchema.safeParse({ ...base, delivery_location: null }).success).toBe(true);
  expect(OrderBodySchema.safeParse({ ...base, delivery_location: { ...pin, lat: 48.8566, lng: 2.3522 } }).success).toBe(false);
  expect(OrderBodySchema.safeParse({ ...base, delivery_location: { lat: 40.4, lng: 49.8 } }).success).toBe(false);
  expect(OrderBodySchema.safeParse({ ...base, delivery_location: { ...pin, source: "gps" } }).success).toBe(false);
});
