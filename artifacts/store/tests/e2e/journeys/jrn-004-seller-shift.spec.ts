import type { Page } from "@playwright/test";
import { test, expect } from "../../helpers/journey-test";
import { randomUUID } from "node:crypto";
import { apiAs, bindStore, createJourneyStore, createStoreUser, knownBug, onHand, useSession } from "../../helpers/journey-store";
import { createGiftBox, createTillCustomer, createTillItem, movedBy, openCashBox, tillSale } from "../../helpers/journey-counter";

/**
 * TestMu TC-120 / JRN-004: a seller (role "staff", default Satıcı role) works a counter shift: sale, discount, debt,
 * return, close (rules §5, §6, §11). Failure branch: a discount over the limit and over-limit debt wait for the owner,
 * a gift box below its own price is refused (#781, ST137), and the owner-only actions are refused by the API.
 */
const fontPx = (page: Page, text: string) =>
  page.getByText(text, { exact: true }).first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));

/**
 * The till opens the receipt of a posted sale: reads "Sale #12" off it, starts the next sale and
 * waits for the outcome line, `outcome(12)`, that the till then shows.
 */
async function receiptNumber(page: Page, outcome: (n: number) => string): Promise<number> {
  const receipt = page.getByRole("dialog", { name: "Sale Completed" });
  const title = receipt.getByText(/^Sale #\d+$/);
  await expect(title).toBeVisible({ timeout: 15_000 });
  const n = Number((await title.textContent())!.slice(6));
  await receipt.getByRole("button", { name: "New Sale" }).click();
  await expect(page.getByRole("status").filter({ hasText: outcome(n) })).toBeVisible();
  return n;
}
const POSTED = (n: number) => `Sale #${n} completed.`;

async function scan(page: Page, code: string) {
  const box = page.getByRole("textbox", { name: "Barcode or product name" });
  await expect(box).toBeEnabled();
  await box.fill(code);
  await box.press("Enter");
  await expect(box).toHaveValue(""); // the till empties the box once the scan's product is in the cart
}

async function complete(page: Page, cashTendered?: string) {
  await page.getByRole("button", { name: "Complete" }).click();
  if (cashTendered) await page.locator("#tendered-amount-modal").fill(cashTendered);
  await page.getByRole("button", { name: "Confirm & Complete Sale" }).click();
}

async function split(page: Page, legs: Record<string, string>) {
  await page.getByRole("radio", { name: "Split" }).click();
  const parts = page.getByRole("group", { name: "Payment parts" });
  for (const [label, amount] of Object.entries(legs)) await parts.getByLabel(label, { exact: true }).fill(amount);
}

test.describe("JRN-004 seller counter shift", () => {
  test("sale, discount, gift box, debt, return and close", async ({ page, context }) => {
    const store = await createJourneyStore("004");
    const owner = await createStoreUser(store, "admin");
    const seller = await createStoreUser(store, "staff");
    const ring = await createTillItem(store, owner, { title: "Qızıl üzük", price: 50, cost: 30, quantity: 10 });
    const chain = await createTillItem(store, owner, { title: "Gümüş zəncir", price: 30, cost: 15, quantity: 10 });
    const box = await createGiftBox(store, owner, "Hədiyyə qutusu", 70, [ring, chain], 2); // takes 2 of each part
    const customer = await createTillCustomer(store, owner, "Aynur Məmmədova");
    await openCashBox(store, owner, { "20": 5 }); // 100.00 AZN opening
    await bindStore(context, store);
    await useSession(context, seller);
    await page.goto("/admin/counter");
    const cart = page.locator("ul.divide-y > li");

    await test.step("1. Search without Azerbaijani letters and scan a barcode", async () => {
      await page.getByRole("textbox", { name: "Barcode or product name" }).fill("qizil");
      const hit = page.getByRole("region", { name: "Barcode or product name" }).getByRole("button", { name: new RegExp(ring.title) });
      await expect(hit).toBeVisible({ timeout: 15_000 });
      await expect(hit).toContainText(ring.sku);
      // The case: the name is shown large and the SKU small.
      const [namePx, skuPx] = [await fontPx(page, ring.title), await fontPx(page, ring.sku)];
      await knownBug("#823", async () => expect(namePx, "name larger than SKU").toBeGreaterThan(skuPx));
      await hit.click();
      await scan(page, chain.barcode);
      await expect(cart).toHaveCount(2);
      await expect(cart.filter({ hasText: chain.title })).toBeVisible();
    });

    let firstSale = 0;
    await test.step("2. 10% discount, half cash half card; 12% waits for the owner", async () => {
      await page.getByLabel("Discount (AZN)", { exact: true }).fill("8"); // 10% of 80.00
      await split(page, { Cash: "36", Card: "36" });
      await complete(page);
      firstSale = await receiptNumber(page, POSTED);
      const sale = await tillSale(store, firstSale);
      expect(sale).toMatchObject({ status: "posted", total_amount: 72, owner_discount: 8, payments: { cash: 36, card: 36 } });
      expect(await movedBy(store, sale.id)).toEqual({ [ring.variantId]: -1, [chain.variantId]: -1 });
      expect(await onHand(store, [ring.variantId, chain.variantId])).toEqual([7, 7]);

      await scan(page, ring.barcode);
      await page.getByLabel("Discount (AZN)", { exact: true }).fill("6"); // 12% of 50.00
      await page.getByRole("radio", { name: "Cash" }).click();
      await complete(page, "44");
      const heldStatus = page.getByRole("status").filter({
        hasText: /^Sale #\d+ is awaiting approval: discount over the limit\. No stock has left yet\. Do not hand over the goods until the owner approves\./,
      });
      await expect(heldStatus).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole("dialog", { name: "Sale Completed" })).toBeHidden();
      const heldNumber = Number((await heldStatus.textContent())!.match(/^Sale #(\d+)/)![1]);
      const held = await tillSale(store, heldNumber);
      expect(held).toMatchObject({ status: "needs_owner", approval_reasons: ["discount_limit"], total_amount: 44 });
      expect(await movedBy(store, held.id)).toEqual({});
      // Owner-only: the seller can neither approve the held sale nor void the posted one.
      expect((await apiAs(store, seller, "POST", `/admin/counter/sales/${held.id}/post-pending`)).status).toBe(403);
      expect((await apiAs(store, seller, "POST", `/admin/counter/sales/${sale.id}/void`, { reason: "x" })).status).toBe(403);
    });

    await test.step("3. A gift box below its own price is refused for the seller", async () => {
      await scan(page, box.barcode);
      const line = cart.filter({ hasText: box.title });
      const price = line.getByRole("textbox", { name: "Unit price" });
      await price.fill("60");
      await price.press("Enter");
      await expect(line.getByRole("status").filter({ hasText: "Only the owner can sell a gift box below its own price." })).toBeVisible();
      await expect(price).toHaveValue("70.00");
      const below = { id: randomUUID(), sold_at: new Date().toISOString(), displayed_total: 60, payment_method: "card",
        lines: [{ variant_id: box.variantId, quantity: 1, charged_unit_price: 60 }] };
      const refused = await apiAs<{ code?: string; error?: string }>(store, seller, "POST", "/admin/counter/sales", below);
      expect(refused).toMatchObject({ status: 403, body: { code: "ST137" } });
      // The owner may lower a box line's price (rules §11).
      const ownerSale = await apiAs<{ status: string }>(store, owner, "POST", "/admin/counter/sales", { ...below, id: randomUUID() });
      expect(ownerSale.body.status).toBe("posted");
      await line.getByRole("button", { name: "Remove" }).click();
      await expect(cart.filter({ hasText: box.title })).toHaveCount(0);
    });

    let debtSale = 0;
    await test.step("4. Sell on debt within the limit; over the limit waits for the owner", async () => {
      await scan(page, ring.barcode);
      await scan(page, ring.barcode);
      await expect(cart.first().getByRole("spinbutton")).toHaveValue("2");
      await split(page, { Cash: "70", Debt: "30" });
      await page.getByLabel("Name or phone").fill("Aynur");
      await page.getByRole("button", { name: new RegExp(customer.phone.replace("+", "\\+")) }).click();
      await complete(page);
      debtSale = await receiptNumber(page, POSTED);
      const sale = await tillSale(store, debtSale);
      expect(sale).toMatchObject({ status: "posted", total_amount: 100, customer_id: customer.id, payments: { cash: 70, debt: 30 } });
      const card = await apiAs<{ balance: number }>(store, seller, "GET", `/admin/counter/customers/${customer.id}`);
      expect(card.body.balance).toBe(30);
      expect(await onHand(store, [ring.variantId])).toEqual([5]);

      const over = await apiAs<{ status: string; approval_reasons: string[] }>(store, seller, "POST", "/admin/counter/sales", {
        id: randomUUID(), sold_at: new Date().toISOString(), displayed_total: 100, customer_id: customer.id,
        payments: [{ method: "debt", amount: 100 }], lines: [{ variant_id: ring.variantId, quantity: 2, charged_unit_price: 50 }] });
      expect(over.body).toMatchObject({ status: "needs_owner", approval_reasons: ["debt_limit"] });
      expect((await apiAs<{ balance: number }>(store, seller, "GET", `/admin/counter/customers/${customer.id}`)).body.balance).toBe(30);
      const writeOff = await apiAs(store, seller, "POST", `/admin/counter/customers/${customer.id}/write-offs`, { amount: 30, reason: "x" });
      expect(writeOff.status).toBe(403); // owner-only
    });

    await test.step("5. Return one item: the refund pays the debt first, then cash; stock goes back", async () => {
      await page.goto(`/admin/returns/new?sale=${debtSale}`);
      await page.getByLabel("Units back").fill("1");
      await page.getByRole("button", { name: "Show the money back" }).click();
      const money = page.getByRole("status").filter({ hasText: "Money back" });
      await expect(money).toContainText("50.00");
      await expect(money.getByRole("listitem")).toHaveText([/Lowers the customer's debt\s*30\.00/, /Cash\s*20\.00/]);
      await page.getByRole("button", { name: "Send for approval" }).click();
      await page.waitForURL(/\/admin\/returns\/[0-9a-f-]{36}$/);
      const returnId = page.url().split("/").pop()!;
      expect((await apiAs(store, seller, "POST", `/admin/returns/${returnId}/approve`)).status).toBe(403);
      expect((await apiAs(store, owner, "POST", `/admin/returns/${returnId}/approve`)).status).toBe(200);
      const { data: ret } = await store.db.from("customer_returns")
        .select("status, refund_total, customer_return_refunds ( method, amount )").eq("id", returnId).single();
      expect(ret).toMatchObject({ status: "posted", refund_total: 50 });
      const legs = ret!.customer_return_refunds as { method: string; amount: number }[];
      const refunds = Object.fromEntries(legs.map((r) => [r.method, Number(r.amount)]));
      expect(refunds).toEqual({ debt: 30, cash: 20 });
      expect((await apiAs<{ balance: number }>(store, seller, "GET", `/admin/counter/customers/${customer.id}`)).body.balance).toBe(0);
      expect(await onHand(store, [ring.variantId])).toEqual([6]);
    });

    await test.step("6. Close the till by denominations; a difference over 5 AZN goes to the owner", async () => {
      // The day's cash in and out besides sales and refunds: a top-up of 10.00 and a cash expense of 5.00.
      const topUp = { kind: "top_up", amount: 10, reason: "Xırda pul", person_id: seller.userId };
      expect((await apiAs(store, seller, "POST", "/admin/cash/movements", topUp)).status).toBe(201);
      const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Baku" });
      const expense = { category: "other", amount: 5, paid_from: "cash", spent_on: today, note: "Su", person_id: seller.userId };
      expect((await apiAs(store, seller, "POST", "/admin/expenses", expense)).status).toBe(201);
      const expected = 100 + 36 + 70 - 20 + 10 - 5; // 191.00: the held sale and the card sales bring no cash
      await page.goto("/admin/cash");
      await expect(page.getByRole("button", { name: "Save the count" })).toBeVisible();
      await expect(page.getByText("Expected cash")).toHaveCount(0); // a blind count (rules §6)
      for (let round = 0; round < 2; round++) {
        await page.getByLabel("100 AZN", { exact: true }).fill("1");
        await page.getByLabel("50 AZN", { exact: true }).fill("1");
        await page.getByLabel("20 AZN", { exact: true }).fill("1");
        await page.getByLabel("10 AZN", { exact: true }).fill("1"); // 180.00 counted: 11.00 short
        await page.getByRole("button", { name: "Save the count" }).click();
        const advice = round === 0 ? "Count the cash once more" : "The difference is still there";
        await expect(page.getByText(advice, { exact: false })).toBeVisible();
      }
      await expect(page.getByText("Expected cash").locator("..")).toContainText(expected.toFixed(2));
      await page.getByLabel("Reason for the difference").fill("Sayımda fərq");
      await page.getByRole("button", { name: "Close the cash box" }).click();
      await expect(page.getByText("The difference is over 5 AZN, so it is awaiting approval.")).toBeVisible();
      const { data: close } = await store.db.from("cash_closes").select("id, expected_amount, counted_amount, difference, needs_owner")
        .eq("store_id", store.id).eq("kind", "close").single();
      expect(close).toMatchObject({ expected_amount: expected, counted_amount: 180, difference: 180 - expected, needs_owner: true });
      expect((await apiAs(store, seller, "POST", `/admin/cash/closes/${close!.id}/approve`, {})).status).toBe(403);
    });
  });
});
