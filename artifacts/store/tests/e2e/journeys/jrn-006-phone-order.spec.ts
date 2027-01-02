import type { Page } from "@playwright/test";
import { test, expect } from "../../helpers/journey-test";
import type { TestStore } from "../../../../api-server/tests/helpers/test-store";
import type { AuthSession } from "../../../../api-server/tests/helpers/auth";
import { generatePhone } from "../../../../api-server/tests/helpers/isolation";
import { apiAs, bakuDay, bindStore, createJourneyStore, createStoreUser, knownBug, onHand, useSession } from "../../helpers/journey-store";
import { createProduct, type JourneyProduct } from "../../helpers/journey-catalog";
import { createCourier } from "../../helpers/journey-courier";
import { createOwnCourierMethod, orderHolds } from "../../helpers/journey-delivery";

/**
 * TestMu TC-122 / JRN-006 — seller (role "staff") takes a phone/WhatsApp order and sends it out.
 * Guards #772 (a hidden product is sold by phone, no raw error key), #710 (accept warns when no fee is set) and
 * #711 (assigning a courier says the order becomes ready for dispatch and leaves the shelf). Rules: docs/rules/04-orders.md
 * (phone orders start phone_verified, pasted Google location, couriers, one WhatsApp message at shipped), 03-stock.md.
 */
const GOOGLE_LINK = "https://www.google.com/maps/place/@40.4093,49.8671,17z";
const OSM_LINK = "https://www.openstreetmap.org/#map=17/40.4093/49.8671";
// A raw dictionary key (Admin.OrderDesk.x) or API error key (product_not_for_sale) shown as text.
const RAW_KEY = /\b(?:Admin|DeliveryTime)\.[A-Za-z.]+|\b[a-z]+(?:_[a-z]+)+\b/;

interface World {
  store: TestStore;
  seller: AuthSession;
  courier: AuthSession;
  customer: AuthSession & { phone: string };
  active: JourneyProduct;
  hidden: JourneyProduct;
}

async function setUp(): Promise<World> {
  const store = await createJourneyStore("006-phone-order");
  const owner = await createStoreUser(store, "admin");
  const seller = await createStoreUser(store, "staff");
  const courier = await createCourier(store, "Rauf Courier");
  const phone = generatePhone();
  const customer = { ...(await createStoreUser(store, "customer", phone)), phone };
  await createOwnCourierMethod(store, owner, { name: "Own courier", price: 4.5 });
  const active = await createProduct(store, owner, { title: "Jrn6 Tea Mug", price: 12.4, cost: 5, quantity: 6 });
  const hidden = await createProduct(store, owner, { title: "Jrn6 Glass Vase", price: 30.25, cost: 10, quantity: 3 });
  const hide = await apiAs(store, owner, "PATCH", "/admin/products/bulk-status", { ids: [hidden.id], status: "hidden" });
  if (hide.status !== 200) throw new Error(`[setUp] hide ${hide.status} ${JSON.stringify(hide.body)}`);
  return { store, seller, courier, customer, active, hidden };
}

async function openAsSeller(page: Page, w: World, path: string): Promise<void> {
  await bindStore(page.context(), w.store);
  await useSession(page.context(), w.seller);
  await page.goto(path);
}

async function addLine(page: Page, title: string): Promise<void> {
  await page.getByRole("searchbox", { name: "Find a product" }).fill(title);
  await page.getByRole("listitem").filter({ hasText: title }).getByRole("button", { name: "Add" }).click();
  await expect(page.getByRole("button", { name: `Remove: ${title}` })).toBeVisible();
}

test.describe("JRN-006 seller takes a phone order and sends it out", () => {
  let w: World;
  test.beforeAll(async () => { w = await setUp(); });
  test.afterAll(async () => { await w?.store.remove(); });

  test("phone order with a hidden product, pinned, accepted, given to a courier and shipped", async ({ page }) => {
    const db = w.store.db;
    const variants = [w.active.variantIds[0]!, w.hidden.variantIds[0]!];
    let orderId = "";

    await test.step("1. Create a phone order with the active and the hidden product and paste a Google Maps link", async () => {
      await openAsSeller(page, w, "/admin/orders/new");
      await expect(page.getByRole("radio", { name: "Phone call" })).toBeChecked();
      await page.getByRole("textbox", { name: "Customer name" }).fill("Leyla Phone");
      await page.getByRole("textbox", { name: "Phone number" }).fill(w.customer.phone);
      await page.getByRole("combobox", { name: "City or district" }).selectOption({ label: "Bakı" });
      await page.getByRole("radio", { name: /Own courier/ }).check();
      await page.getByRole("textbox", { name: "Delivery address" }).fill("Nizami küç. 10");
      await page.getByRole("textbox", { name: "Location link (WhatsApp)" }).fill(GOOGLE_LINK);
      await page.getByRole("button", { name: "Check" }).click();
      await expect(page.getByText("Location found.")).toBeVisible();
      await page.getByRole("radio", { name: /As soon as possible/ }).check();
      await addLine(page, "Jrn6 Glass Vase");
      await addLine(page, "Jrn6 Tea Mug");
      await page.getByRole("button", { name: "Save order" }).click();
      // The server works out the fee first (4.50 from the method); the seller tells the customer and saves.
      await expect(page.getByRole("region", { name: "Summary" })).toContainText("47.15 AZN");
      await page.getByRole("button", { name: "Save with these amounts" }).click();
      await page.waitForURL(/\/admin\/orders\/[0-9a-f-]{36}/);
      orderId = new URL(page.url()).pathname.split("/").pop()!;

      await expect(page.getByRole("heading", { name: /^Order #1001$/ })).toBeVisible();
      await expect(page.locator("main").getByText("Phone Verified", { exact: true }).first()).toBeVisible();
      await expect(page.getByRole("region", { name: "Delivery address" })).toContainText("Pinned on the map");
      await expect(page.getByText("A customer account has this number")).toBeVisible();
      await expect(page.locator("main")).not.toContainText(RAW_KEY);

      const { data: order } = await db.from("orders").select("*").eq("id", orderId).single();
      expect(order).toMatchObject({
        status: "phone_verified", source: "phone", entered_by: w.seller.userId, user_id: w.customer.userId,
        subtotal_azn: 42.65, delivery_fee_azn: 4.5, total_azn: 47.15, delivery_kind: "own_courier",
        delivery_lat: 40.4093, delivery_lng: 49.8671, address_source: "pin", order_number: 1001,
      });
      const { data: lines } = await db.from("order_items").select("variant_id, quantity, line_total").eq("order_id", orderId);
      expect(lines?.map((l) => [l.variant_id, Number(l.quantity), Number(l.line_total)]).sort())
        .toEqual([[variants[0], 1, 12.4], [variants[1], 1, 30.25]].sort());
      // Held at placement, still on the shelf (rules §3).
      expect((await orderHolds(w.store, orderId)).map((h) => [h.holdType, h.status, h.quantity])).toEqual([
        ["order_hold", "active", 1], ["order_hold", "active", 1],
      ]);
      expect(await onHand(w.store, variants)).toEqual([6, 3]);
    });

    await test.step("2. Press the main accept button without setting a delivery fee", async () => {
      // #710 expects one main "Accept" button that warns when no fee is set yet and still accepts.
      const accept = page.locator("main").getByRole("button", { name: /^accept/i });
      await knownBug("#710", async () => {
        await expect(accept, "the order page has a main Accept button").toBeVisible({ timeout: 3_000 });
        await accept.click();
        await expect(page.getByText(/delivery fee is not set/i), "accept warns about the missing fee").toBeVisible();
      });
      // A phone order needs no separate accept: it starts as phone_verified, with no confirmation call (rules §4).
      const { data } = await db.from("orders").select("status").eq("id", orderId).single();
      expect(data?.status).toBe("phone_verified");
    });

    await test.step("3. Set the fee and a time window, then assign a courier", async () => {
      // The fee is the method's (never typed, rules §4); a seller has no fee box.
      await expect(page.getByRole("region", { name: "Order Info" })).toContainText("4.50 AZN");
      await expect(page.locator("#order-delivery-fee")).toHaveCount(0);
      const day = bakuDay(2);
      const win = page.getByRole("region", { name: "Agreed time window" });
      await win.getByRole("button", { name: "Change window" }).click();
      await win.getByLabel("Day").fill(day);
      await win.getByLabel("From").fill("14:00");
      await win.getByLabel("To").fill("16:00");
      await win.getByRole("button", { name: "Save" }).click();
      await expect(win.getByRole("button", { name: "Change window" })).toBeVisible();
      await expect(win.locator("p").first()).toContainText("14:00–16:00");

      const delivery = page.getByRole("region", { name: "Delivery", exact: true });
      await expect(delivery).toContainText(/makes the order .Ready to dispatch.: the goods leave the shelf and go with the courier/);
      await delivery.getByRole("combobox", { name: "Courier" }).selectOption({ label: "Rauf Courier · 0 open orders" });
      await delivery.getByRole("button", { name: "Assign courier" }).click();
      await expect(page.locator("main").getByText("Ready to dispatch", { exact: true }).first()).toBeVisible();
      await expect(delivery.getByRole("button", { name: "Change courier" })).toBeVisible();

      const { data: order } = await db.from("orders").select("*").eq("id", orderId).single();
      expect(order).toMatchObject({
        status: "ready_for_dispatch", courier_id: w.courier.userId, carrier_user_id: w.courier.userId,
        delivery_time_choice: "date", promised_from: day, promised_to: day,
        delivery_slot_start: "14:00:00", delivery_slot_end: "16:00:00", delivery_fee_azn: 4.5, total_azn: 47.15,
      });
      // The goods left the shelf: holds fulfilled, on hand down by one each, one sale movement per line.
      expect((await orderHolds(w.store, orderId)).map((h) => h.status)).toEqual(["fulfilled", "fulfilled"]);
      expect(await onHand(w.store, variants)).toEqual([5, 2]);
      const { data: moves } = await db.from("stock_movements").select("variant_id, quantity_delta").eq("reference_id", orderId);
      expect(moves?.map((m) => [m.variant_id, Number(m.quantity_delta)]).sort()).toEqual([[variants[0], -1], [variants[1], -1]].sort());
    });

    await test.step("4. Mark it shipped", async () => {
      const box = page.locator("main").getByRole("complementary");
      await box.getByRole("combobox", { name: "Update Status" }).selectOption({ label: "Shipped" });
      await expect(box).toContainText("When you save, the customer gets a WhatsApp message: items, total and, if they have an account, a tracking link.");
      await box.getByRole("button", { name: "Save Status" }).click();
      await expect(box).toContainText("The customer gets one WhatsApp message, only when the order is “Shipped”.");

      const { data } = await db.from("orders").select("status").eq("id", orderId).single();
      expect(data?.status).toBe("shipped");
      // One customer message for the whole order, written when it went on the way (#615).
      const notifications = async () =>
        (await db.from("notifications").select("type, recipient, payload").eq("payload->>order_id", orderId)).data;
      const expected = [{
        type: "status_changed", recipient: w.customer.phone,
        payload: { order_id: orderId, status: "shipped", old_status: "ready_for_dispatch", delivery_fee: 4.5, total: 47.15 },
      }];
      await expect.poll(notifications).toEqual(expected);
      // Reload and re-check so a late second notification written after the status save would be caught.
      await page.reload();
      await expect(page.getByRole("heading", { name: /^Order #1001$/ })).toBeVisible();
      expect(await notifications()).toEqual(expected);
    });
  });

  test("failure branch: a non-Google map link is refused with a readable message", async ({ page }) => {
    for (const text of [OSM_LINK, "https://google.com.example.net/maps/@40.4093,49.8671,17z"]) {
      const res = await apiAs(w.store, w.seller, "POST", "/admin/location-link", { text });
      expect(res, text).toEqual({ status: 422, body: { error: "not_google", code: "not_google" } });
    }
    await openAsSeller(page, w, "/admin/orders/new");
    await page.getByRole("textbox", { name: "Location link (WhatsApp)" }).fill(OSM_LINK);
    await page.getByRole("button", { name: "Check" }).click();
    await expect(page.getByText("Only Google Maps links are accepted.")).toBeVisible();
    await expect(page.getByText("Location found.")).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText(RAW_KEY);
  });
});
