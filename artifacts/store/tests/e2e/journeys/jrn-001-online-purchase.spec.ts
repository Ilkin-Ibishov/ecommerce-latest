import { test, expect } from "../../helpers/journey-test";
import { apiAs, bindStore, createJourneyStore, createStoreUser, knownBug, onHand, openAs } from "../../helpers/journey-store";
import { createProduct } from "../../helpers/journey-catalog";
import { orderHolds } from "../../helpers/journey-delivery";
import { AZ_DATE, addBakuDelivery, codeStep, lastCode, readOrder, typeCode } from "../../helpers/journey-online";
import { generatePhone } from "../../../../api-server/tests/helpers/isolation";

/**
 * TestMu TC-117 / JRN-001: a customer who is not signed in buys a variant product online, confirms the number with
 * the WhatsApp code, and follows the order to delivery; then reviews it. Guards #754 (variants), #703 (success page)
 * and #704 (dates, delivery day and note on My orders and tracking), whose checks run through knownBug. */
const L_PRICE = 45.5, FEE = 5, NOTE = "Zəngdən əvvəl yazın";
/** Short checks of the open issues, once the page around them has loaded. */
const finding = expect.configure({ timeout: 1_000 });

test.describe("JRN-001 Customer buys a variant product online and tracks it to delivery", () => {
  test("search, variant, code checkout, owner delivers, My orders, tracking and review", async ({ page, browser }) => {
    const store = await createJourneyStore("001", "Jrn Geyim");
    const [owner, courier] = await Promise.all([createStoreUser(store, "admin"), createStoreUser(store, "courier")]);
    const methodId = await addBakuDelivery(store, owner);
    const title = `Kofta ${Date.now().toString(36)}`;
    const product = await createProduct(store, owner, { title, price: 40, cost: 18, quantity: 0, variants: [
      { value: "S", price: 40, cost: 18, quantity: 4 }, { value: "L", price: L_PRICE, cost: 20, quantity: 2 }] });
    const [sId, lId] = product.variantIds as [string, string];
    const phone = generatePhone();
    await bindStore(page.context(), store);
    let orderId = "", dayText = "", successStages: string[] = [];

    await test.step("1. Open the store, search for the variant product and open its page", async () => {
      await page.goto("/az");
      const search = page.getByRole("banner").getByRole("searchbox", { name: "Axtar" });
      await search.fill(title);
      await search.press("Enter");
      await page.waitForURL(/\/az\/search\?q=/);
      await page.locator("main").getByRole("link", { name: new RegExp(title) }).click();
      const main = page.locator("main");
      await expect(main.getByRole("heading", { level: 1 })).toHaveText(title);
      await expect(main.getByRole("radio", { name: "S" })).toBeChecked();
      await expect(main).toContainText(/40\.00 AZN[\s\S]*Son 4 ədəd/);
      await main.getByRole("radio", { name: "L" }).click();
      await expect(main).toContainText(/45\.50 AZN[\s\S]*Son 2 ədəd/);
    });

    await test.step("2. Choose a variant and add it to the cart, then open the cart", async () => {
      await page.getByRole("button", { name: "Səbətə əlavə et" }).click();
      await page.getByRole("banner").getByRole("button", { name: "Səbət", exact: true }).click();
      const cart = page.getByRole("dialog", { name: /Səbət/ });
      const line = cart.getByRole("list", { name: "Səbət" }).getByRole("listitem");
      await expect(line).toHaveCount(1);
      await expect(line).toContainText(title);
      await expect(line.getByText("L", { exact: true })).toBeVisible();
      await expect(line).toContainText("45.50 AZN");
      await expect(cart.getByRole("contentinfo")).toContainText(/Cəmi\s*45\.50 AZN/);
    });

    await test.step("3. Checkout: name, phone, Baku address, delivery day; a wrong code, then the right one", async () => {
      await page.getByRole("dialog", { name: /Səbət/ }).getByRole("link", { name: "Sifariş ver" }).click();
      await page.getByRole("textbox", { name: "Ad Soyad" }).fill("Aysel Məmmədova");
      await page.getByRole("textbox", { name: "WhatsApp nömrəsi" }).fill(phone);
      await page.getByRole("radio", { name: "Çatdırılsın" }).check();
      await page.getByRole("combobox", { name: "Şəhər və ya rayon" }).selectOption("Bakı");
      await page.getByRole("radio", { name: /Bakı daxili/ }).check();
      await page.getByRole("radio", { name: "Günü seçim" }).check();
      const day = page.getByRole("combobox", { name: "Gün" });
      await day.selectOption({ index: 2 });
      dayText = (await day.locator("option:checked").textContent())!.split(",")[0]!.trim();
      const dayValue = await day.inputValue();
      await page.getByRole("textbox", { name: "Qeyd (istəyə görə)" }).fill(NOTE);
      const submit = page.getByRole("complementary", { name: "Sifariş icmalı" }).getByRole("button", { name: /Sifariş ver/ });
      await expect(submit).toHaveText("Sifariş ver · 50.50 AZN");

      // Failure branch: a missing field shows its message in view, and the customer fixes it and goes on.
      await submit.click();
      const address = page.getByRole("textbox", { name: "Çatdırılma ünvanı" });
      await expect(address).toHaveAttribute("aria-invalid", "true");
      await expect(page.getByText("Bu sahəni doldurun")).toBeInViewport();
      await address.fill("Nərimanov r., Təbriz küç. 12");
      await submit.click();
      await expect(codeStep(page)).toContainText(phone);

      const code = await lastCode(store, phone);
      await typeCode(page, code === "100000" ? "100001" : "100000");
      await expect(codeStep(page).getByRole("alert")).toBeInViewport();
      expect((await store.db.from("orders").select("id").eq("store_id", store.id)).data).toHaveLength(0);
      expect((await store.db.from("users").select("id").eq("phone", phone)).data).toHaveLength(0);

      const placed = page.waitForResponse((r) => r.url().endsWith("/api/orders") && r.request().method() === "POST");
      await typeCode(page, code);
      const res = await placed;
      expect(res.status(), await res.text()).toBe(201);
      orderId = ((await res.json()) as { orderId: string }).orderId;
      const { data: user } = await store.db.from("users").select("id, full_name").eq("phone", phone).single();
      expect(user).toMatchObject({ full_name: "Aysel Məmmədova" });
      const order = await readOrder(store, orderId);
      expect(order).toMatchObject({
        user_id: user!.id, status: "pending", customer_phone: phone, city: "Bakı", delivery_method_id: methodId,
        subtotal_azn: L_PRICE, delivery_fee_azn: FEE, total_azn: L_PRICE + FEE, notes: NOTE, order_number: 1001,
        delivery_time_choice: "date", promised_from: dayValue, promised_to: dayValue,
      });
      expect(order.order_items).toEqual([expect.objectContaining({ variant_id: lId, quantity: 1, product_price_snapshot: L_PRICE, line_total: L_PRICE })]);
      expect(await orderHolds(store, orderId)).toEqual([{ variantId: lId, quantity: 1, status: "active", holdType: "order_hold" }]);
      expect(await onHand(store, [sId, lId])).toEqual([4, 2]);
    });

    await test.step("4. Read the success page", async () => {
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sifariş qəbul edildi!");
      const main = page.locator("main");
      await expect(main).toContainText(/Sifariş nömrəsi:\s*#10\d\d/);
      await expect(main).toContainText(new RegExp(`Nə vaxt:\\s*${dayText}`));
      const items = main.getByRole("region", { name: /Sifariş Məhsulları/ });
      await expect(items).toContainText(new RegExp(`${title}\\s*·\\s*L\\s*×1\\s*45\\.50 AZN`));
      await expect(main).toContainText("50.50 AZN");
      // #703: opens at the top, lists the delivery fee under the items, and uses the tracking page's stage names.
      await knownBug("#703", async () => {
        await finding.poll(() => page.evaluate(() => window.scrollY), { message: "success page opens at the top" }).toBe(0);
        await finding(items, "delivery line under the items").toContainText(/Çatdırılma\D*5\.00 AZN/);
      });
      successStages = (await main.getByRole("region", { name: "Bundan sonra nə olur?" }).getByRole("listitem").locator(":scope > span:nth-child(2) > span:first-child").allTextContents()).map((s) => s.trim());
      expect(successStages.length).toBeGreaterThan(0);
      await main.getByRole("link", { name: "Sifarişi izlə" }).click();
      const stepper = page.getByRole("region", { name: "Sifarişin gedişi" });
      await expect(stepper).toBeVisible();
      await knownBug("#703", async () => { for (const st of successStages) await finding(stepper, `stage "${st}"`).toContainText(st); });
    });

    await test.step("5. As owner: accept, assign a courier, mark shipped, then delivered", async () => {
      const desk = await openAs(browser, store, owner);
      const admin = desk.page;
      await admin.goto(`/admin/orders/${orderId}`);
      const status = admin.getByRole("combobox", { name: "Update Status" });
      const answer = (path: string) => admin.waitForResponse((r) => r.url().endsWith(`/api/admin/orders/${orderId}/${path}`) && r.request().method() !== "GET");
      const save = async (to: string, dbStatus: string) => {
        await status.selectOption(to);
        const saved = answer("status");
        await admin.getByRole("button", { name: "Save Status" }).click();
        expect((await saved).status()).toBe(200);
        expect((await readOrder(store, orderId)).status).toBe(dbStatus);
      };
      await save("Phone Verified", "phone_verified");
      expect((await orderHolds(store, orderId))[0]!.status).toBe("active");

      const delivery = admin.getByRole("region", { name: "Delivery", exact: true });
      await delivery.getByRole("combobox", { name: "Courier" }).selectOption(courier.userId);
      const assigned = answer("carrier");
      await delivery.getByRole("button", { name: "Assign courier" }).click();
      expect((await assigned).ok()).toBe(true);
      await expect(admin.getByRole("heading", { level: 1 }).locator("..")).toContainText("Ready to dispatch");
      expect(await readOrder(store, orderId)).toMatchObject({ status: "ready_for_dispatch", courier_id: courier.userId });
      expect((await orderHolds(store, orderId))[0]!.status).toBe("fulfilled");
      expect(await onHand(store, [sId, lId])).toEqual([4, 1]);
      const { data: moves } = await store.db.from("stock_movements").select("variant_id, quantity_delta, reason")
        .eq("store_id", store.id).eq("reference_id", orderId);
      expect(moves).toEqual([{ variant_id: lId, quantity_delta: -1, reason: "online_sale" }]);

      await save("Shipped", "shipped");
      const messages = async () => (await store.db.from("notifications").select("type, recipient, status, payload")
        .eq("store_id", store.id).eq("payload->>order_id", orderId)).data;
      await expect.poll(messages).toEqual([expect.objectContaining({
        type: "status_changed", recipient: phone, status: "sent", payload: expect.objectContaining({ status: "shipped", total: 50.5 }) })]);

      // Before delivery the customer may not review yet.
      await page.goto(`/az/products/${product.slug}`);
      await expect(page.getByRole("region", { name: /Rəylər/ })).toContainText("sifarişi sizə çatdırılmış olmalıdır");

      await save("Delivered", "delivered");
      expect(await messages()).toHaveLength(1);
      await desk.context.close();
    });

    await test.step("6. As the customer: My orders, tracking, then a review", async () => {
      await page.goto("/az/profile");
      const card = page.getByRole("tabpanel", { name: /Sifarişlərim/ }).getByRole("article");
      await expect(card).toHaveCount(1);
      await expect(card).toContainText(/#10\d\d[\s\S]*Çatdırılıb/);
      await knownBug("#704", async () => {
        await finding(card, "card date reads like 24 dekabr").toContainText(AZ_DATE);
        await finding(card, "card date has no M12").not.toContainText(/\bM\d{1,2}\b/);
        await finding(card, "card shows the delivery day").toContainText(dayText);
      });

      await page.goto(`/az/orders/${orderId.slice(0, 8)}`);
      const main = page.locator("main");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sifarişiniz çatdırıldı");
      await expect(main).toContainText(dayText);
      await knownBug("#704", async () => {
        await finding(main, "tracking shows the customer note").toContainText(NOTE);
        await finding(main, "tracking dates have no M12").not.toContainText(/\bM\d{1,2}\b/); });

      await page.goto(`/az/products/${product.slug}`);
      const reviews = page.getByRole("region", { name: /Rəylər/ });
      await reviews.getByRole("button", { name: "5 ulduz" }).click();
      await reviews.getByRole("textbox", { name: "Rəy yazın" }).fill("Ölçü düz gəldi, tez çatdı.");
      await reviews.getByRole("button", { name: "Rəy göndər" }).click();
      await expect(reviews).toContainText("Moderasiyadan sonra görünəcək");
      const { data: rows } = await store.db.from("comments").select("product_id, rating, approved, content").eq("store_id", store.id);
      expect(rows).toEqual([{ product_id: product.id, rating: 5, approved: false, content: "Ölçü düz gəldi, tez çatdı." }]);
      expect((await apiAs(store, null, "GET", `/products/${product.id}/comments`)).body).toEqual([]);
    });
  });
});
