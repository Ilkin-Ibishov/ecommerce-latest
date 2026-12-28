import type { Page } from "@playwright/test";
import { test, expect } from "../../helpers/journey-test";
import { apiAs, bindStore, createJourneyStore, createStoreUser, knownBug, openAs, useSession } from "../../helpers/journey-store";
import { createProduct } from "../../helpers/journey-catalog";
import { orderHolds } from "../../helpers/journey-delivery";
import { addBakuDelivery, readOrder } from "../../helpers/journey-online";

/**
 * TestMu TC-118 / JRN-002: a signed-in customer sends an order as a gift; the sender pays in advance. Guards #763 (the
 * phone's sticky bar named cash on delivery in gift mode) and #287 (gift orders). Runs at phone width, where the
 * sticky bar is shown. Checks of open issues run through knownBug,
 * so one open issue does not hide the steps after it.
 */
test.use({ viewport: { width: 390, height: 844 } });

const OWN_ADDRESS = "Yasamal r., Şərifzadə küç. 5";
const GIFT = { name: "Leyla Həsənova", phone: "+994551234567", address: "Xətai r., Babək pr. 20", card: "Ad günün mübarək!" };
const finding = expect.configure({ timeout: 1_000 });
/** The phone's sticky total bar: "<total label> · <how it is paid>". */
const payBar = (page: Page) => page.getByText(/^(Məhsulların məbləği|Cəmi) · /);

async function startCheckout(page: Page, slug: string): Promise<void> {
  await page.goto(`/az/products/${slug}`);
  await page.getByRole("button", { name: "Səbətə əlavə et" }).click();
  await page.goto("/az/checkout");
  await page.getByRole("radio", { name: "Çatdırılsın" }).check();
}

test.describe("JRN-002 Customer sends a gift to someone else (gift mode, prepaid)", () => {
  test("gift checkout pays in advance, keeps the own address default, owner sees the gift", async ({ page, browser }) => {
    const store = await createJourneyStore("002", "Jrn Gül");
    const [owner, customer] = await Promise.all([createStoreUser(store, "admin"), createStoreUser(store, "customer")]);
    await addBakuDelivery(store, owner);
    // Precondition through the service client: the owner's switch in Settings > Gift does not save (#819, last test).
    const on = await store.db.from("store_settings").insert({ store_id: store.id, key: "recipient_orders_enabled", value: "true" });
    expect(on.error).toBeNull();
    const own = await apiAs<{ id: string }[]>(store, customer, "POST", "/profile/addresses",
      { label: "Ev", city: "Bakı", address_line: OWN_ADDRESS, is_default: true });
    expect(own.status).toBe(201);
    const product = await createProduct(store, owner, { title: `Gül dəsti ${Date.now().toString(36)}`, price: 30, cost: 12, quantity: 4 });
    await bindStore(page.context(), store);
    await useSession(page.context(), customer);
    let orderId = "";

    await test.step("1. Add a product to the cart and switch on gift mode at checkout", async () => {
      await startCheckout(page, product.slug);
      await expect(payBar(page)).toHaveText(/ · Ödəniş çatdırılmada, nağd$/);
      await page.getByRole("switch", { name: "Hədiyyə kimi göndər" }).click();
      const payment = page.getByRole("region", { name: "Ödəniş" });
      await expect(payment).toContainText("Qabaqcadan ödəniş");
      await expect(payment).not.toContainText("Çatdırılmada ödəniş");
      await expect(payBar(page)).toHaveText(/ · Qabaqcadan ödəniş$/);
      // Failure branch: with the recipient not allowed to pay, cash at the door is not offered at all.
      await expect(page.getByRole("radiogroup", { name: "Ödənişi kim edir?" })).toHaveCount(0);
      // The own saved address is not the recipient's: gift mode starts the address empty.
      await expect(page.getByRole("textbox", { name: "Hədiyyəni alanın ünvanı" })).toHaveValue("");
    });

    await test.step("2. Enter the recipient, address and gift note; place the order", async () => {
      await page.getByRole("textbox", { name: "Ad Soyad" }).fill("Rauf Əliyev");
      await page.getByRole("textbox", { name: "Hədiyyəni alanın adı" }).fill(GIFT.name);
      await page.getByRole("textbox", { name: "Alanın telefonu" }).fill(GIFT.phone);
      await page.getByRole("radio", { name: /Bakı daxili/ }).check();
      await page.getByRole("textbox", { name: "Hədiyyəni alanın ünvanı" }).fill(GIFT.address);
      await page.getByRole("textbox", { name: "Təbrik kartının mətni" }).fill(GIFT.card);
      await page.getByRole("radio", { name: /Mümkün qədər tez/ }).check();
      await expect(payBar(page)).toHaveText("Cəmi · Qabaqcadan ödəniş");
      const placed = page.waitForResponse((r) => r.url().endsWith("/api/orders") && r.request().method() === "POST");
      await page.getByRole("button", { name: "Sifariş ver", exact: true }).click();
      const res = await placed;
      expect(res.status(), await res.text()).toBe(201);
      orderId = ((await res.json()) as { orderId: string }).orderId;
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sifariş qəbul edildi!");

      const order = await readOrder(store, orderId);
      expect(order).toMatchObject({ user_id: customer.userId, status: "pending", delivery_address: GIFT.address, city: "Bakı",
        subtotal_azn: 30, delivery_fee_azn: 5, total_azn: 35 });
      expect(order.order_recipients).toEqual([expect.objectContaining({ recipient_name: GIFT.name, recipient_phone: GIFT.phone,
        card_text: GIFT.card, card_from: "Rauf Əliyev", payer: "sender", hide_prices: true, call_first: "sender" })]);
      expect(await orderHolds(store, orderId)).toEqual([{ variantId: product.variantIds[0], quantity: 1, status: "active", holdType: "order_hold" }]);

      // The success page's payment words follow the gift: paid in advance, not cash to the courier.
      const main = page.locator("main");
      await knownBug("#820", () => finding(main, "prepaid instructions on the success page").toContainText("Qabaqcadan"));
      await knownBug("#820", () => finding(main, "no cash words on the success page").not.toContainText(/nağd|Çatdırılmada \d|kuryerə edirsiniz/));

      // Failure branch at the API: a gift paid by the recipient at the door is refused in this store.
      const refused = await apiAs<{ error: string }>(store, customer, "POST", "/orders", {
        items: [{ product_id: product.id, quantity: 1 }], customer_name: "Rauf Əliyev", delivery_address: GIFT.address,
        city: "Bakı", delivery_method_id: order.delivery_method_id, delivery_time: { choice: "asap" }, displayed_total: 30, displayed_delivery_fee: 5,
        gift: { recipient_name: GIFT.name, recipient_phone: GIFT.phone, payer: "recipient", hide_prices: false },
      });
      expect(refused).toMatchObject({ status: 400, body: { error: "recipient_invalid" } });
      expect((await store.db.from("orders").select("id").eq("store_id", store.id)).data).toHaveLength(1);
    });

    await test.step("3. Start a new checkout", async () => {
      await startCheckout(page, product.slug);
      const saved = page.getByRole("group", { name: "Saxlanmış ünvanlar" });
      await expect(saved.getByRole("radio", { name: /^Ev/ })).toBeChecked();
      await expect(page.getByRole("textbox", { name: "Çatdırılma ünvanı" })).toHaveValue(OWN_ADDRESS);
      const { data: book } = await store.db.from("customer_addresses").select("address_line, is_default, is_gift")
        .eq("store_id", store.id).eq("user_id", customer.userId).order("created_at");
      expect(book).toEqual([
        { address_line: OWN_ADDRESS, is_default: true, is_gift: false },
        { address_line: GIFT.address, is_default: false, is_gift: true },
      ]);
    });

    await test.step("4. As owner, open the order", async () => {
      const desk = await openAs(browser, store, owner);
      await desk.page.goto(`/admin/orders/${orderId}`);
      const gift = desk.page.getByRole("region", { name: /^Gift/ });
      await expect(gift).toContainText("Surprise");
      for (const text of [GIFT.name, GIFT.phone, "Sender, in advance", "Hidden: no receipt or price in the box", GIFT.card, "From: Rauf Əliyev"]) {
        await expect(gift).toContainText(text);
      }
      // What goes in the box for the recipient: the packing slip and the card carry no price.
      await desk.page.goto(`/admin/orders/${orderId}/gift-print?mode=slip`);
      // The print-out renders its own <main> inside the admin layout.
      const printout = desk.page.locator("main main");
      await expect(printout).toContainText(GIFT.name);
      await expect(printout).toContainText(product.title);
      await expect(printout).not.toContainText(/AZN|₼|\d+\.\d{2}/);
      await desk.page.goto(`/admin/orders/${orderId}/gift-print?mode=card`);
      await expect(printout).toContainText(GIFT.card);
      await expect(printout).not.toContainText(/AZN|₼|\d+\.\d{2}/);
      await desk.context.close();
    });
  });

  test("the owner switches the gift module on in Settings > Gift", async ({ browser }) => {
    const store = await createJourneyStore("002-switch");
    const owner = await createStoreUser(store, "admin");
    const desk = await openAs(browser, store, owner);
    await desk.page.goto("/admin/settings");
    await desk.page.getByRole("button", { name: "Gift", exact: true }).click();
    const toggle = desk.page.getByRole("switch", { name: "Shoppers can send an order as a gift" });
    const saved = desk.page.waitForResponse((r) => r.url().endsWith("/api/admin/settings") && r.request().method() === "PATCH");
    await toggle.click();
    const res = await saved;
    const body = await res.text();
    await knownBug("#819", async () => expect(res.status(), `PATCH /admin/settings ${res.request().postData()} → ${body}`).toBe(200));
    // Today the API refuses the key; once it saves, the switch and the shop window must agree with it.
    if (res.status() === 200) {
      await expect(toggle).toBeChecked();
      const site = await apiAs<{ gift: { enabled: boolean } }>(store, null, "GET", "/site-settings");
      expect(site.body.gift.enabled).toBe(true);
    } else {
      expect(body, "the refusal is the one #819 describes").toContain("recipient_orders_enabled");
    }
    await desk.context.close();
  });
});
