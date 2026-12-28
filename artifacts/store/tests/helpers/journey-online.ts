import { expect, type Page } from "@playwright/test";
import type { TestStore } from "../../../api-server/tests/helpers/test-store";
import type { AuthSession } from "../../../api-server/tests/helpers/auth";
import { apiAs } from "./journey-store";

/**
 * Online-order journeys (JRN-001, JRN-002): what a store needs before a customer can order from its shop window, and
 * the reads a journey asserts with. Everything goes through the API where the owner has a way to do it, else the
 * service client, and every read is scoped to the journey's store.
 */

/** An Azerbaijani date as the shop window should write it (#704): "24 dekabr", never "M12 24". */
export const AZ_DATE = /\b\d{1,2} (yanvar|fevral|mart|aprel|may|iyun|iyul|avqust|sentyabr|oktyabr|noyabr|dekabr)\b/;

/** The owner adds the ready-made delivery methods (rules §4) and gets the id of the Baku one (5 AZN, free over 150). */
export async function addBakuDelivery(store: TestStore, owner: AuthSession): Promise<string> {
  const res = await apiAs(store, owner, "POST", "/admin/delivery-methods/preset", {});
  if (res.status !== 201) throw new Error(`[addBakuDelivery] ${res.status} ${JSON.stringify(res.body)}`);
  const { data, error } = await store.db.from("delivery_methods").select("id").eq("store_id", store.id).eq("name", "Bakı daxili").single();
  if (error || !data) throw new Error(`[addBakuDelivery] method: ${error?.message}`);
  return data.id;
}

/** The sign-in code the dev OTP store holds for `phone` in this store (GET /api/dev/last-otp, never in production). */
export async function lastCode(store: TestStore, phone: string): Promise<string> {
  const res = await apiAs<{ code: string }>(store, null, "GET", `/dev/last-otp?phone=${encodeURIComponent(phone)}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.code;
}

/** The checkout's WhatsApp code dialog for a shopper who is not signed in (#588). */
export const codeStep = (page: Page) => page.getByRole("dialog").filter({ has: page.getByTestId("login-otp") });

/** Types `code` into the code dialog and presses its confirm-and-order button. */
export async function typeCode(page: Page, code: string): Promise<void> {
  await page.getByTestId("login-otp").fill(code);
  await codeStep(page).getByRole("button", { name: "Təsdiqlə və sifariş ver" }).click();
}

/** One order of the store with its lines and its gift row (reservations: `orderHolds` in journey-delivery.ts). */
export async function readOrder(store: TestStore, orderId: string) {
  const { data, error } = await store.db
    .from("orders")
    .select("*, order_items(*), order_recipients(*)")
    .eq("store_id", store.id).eq("id", orderId).single();
  if (error || !data) throw new Error(`[readOrder] ${error?.message}`);
  return data;
}
