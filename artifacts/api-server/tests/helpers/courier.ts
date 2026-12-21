import { randomUUID } from "node:crypto";
import { cleanupTestUser } from "./cleanup.js";
import { DEFAULT_STORE_ID, serviceClient } from "./store.js";

/**
 * A delivery order with no delivery method reaches ready_for_dispatch only with a courier whenever its store has one
 * (DL023), and other test files keep couriers in the same store while they run. A test that walks such an order to
 * ready_for_dispatch makes its own courier, puts it on the order first, and removes it afterwards.
 */
export async function createCourier(): Promise<string> {
  const admin = serviceClient(DEFAULT_STORE_ID);
  const phone = `99455${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;
  const { data, error } = await admin.auth.admin.createUser({
    phone, phone_confirm: true, user_metadata: { test: randomUUID() },
  });
  if (error || !data.user) throw new Error(`courier user: ${error?.message}`);
  const { error: roleErr } = await admin.from("users").update({ role: "courier" }).eq("id", data.user.id);
  if (roleErr) throw new Error(`courier role: ${roleErr.message}`);
  return data.user.id;
}

/** Puts the courier on an order that has not reached ready_for_dispatch yet. */
export async function giveOrderCourier(orderId: string, courierId: string): Promise<void> {
  const { error } = await serviceClient(DEFAULT_STORE_ID).from("orders").update({ courier_id: courierId }).eq("id", orderId);
  if (error) throw new Error(`order courier: ${error.message}`);
}

/** Never leave the user a courier: the order keeps its history, the role goes back to customer, the user is cleaned up. */
export async function removeCourier(courierId: string): Promise<void> {
  await serviceClient(DEFAULT_STORE_ID).from("users").update({ role: "customer" }).eq("id", courierId);
  await cleanupTestUser(courierId);
}
