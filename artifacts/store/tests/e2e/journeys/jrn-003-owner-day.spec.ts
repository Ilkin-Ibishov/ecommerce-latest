import type { Page } from "@playwright/test";
import { test, expect, termValue } from "../../helpers/journey-test";
import { apiAs, apiOk, bakuDay, bakuYear, createJourneyStore, createStoreUser, nameUser, openAs } from "../../helpers/journey-store";
import { createProduct } from "../../helpers/journey-catalog";
import { openCashBox } from "../../helpers/journey-counter";
import { blindClose, counterSale, lastClose, sumAzn, type TillSale } from "../../helpers/journey-money";

/**
 * TestMu TC-119 / JRN-003 (persona: owner): "Owner runs a day: receive goods, change a price, review sales, close the
 * till". Guards rules §3 (goods receipt number, landed cost spread over lines), §5 (a sale keeps its price), §6 (blind
 * close by denominations, a seller's difference over 5 AZN waits for the owner, a closed day is not edited).
 */
test.use({ actionTimeout: 15_000 });
const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function openDay(label: string) {
  const store = await createJourneyStore(label);
  const [owner, seller] = await Promise.all([createStoreUser(store, "admin"), createStoreUser(store, "staff")]);
  await Promise.all([nameUser(store, owner, "Jrn Owner"), nameUser(store, seller, "Jrn Seller")]);
  const mug = await createProduct(store, owner, { title: "Journey Mug", price: 12.35, cost: 6, quantity: 20 });
  await openCashBox(store, owner, { "10": 5 }); // the owner's first count: 50.00 AZN in the box
  return { store, owner, seller, mug };
}

test.describe("JRN-003 owner runs a day", () => {
  test("receive goods, change a price, review sales, close the till, read the reports", async ({ browser }) => {
    test.setTimeout(120_000);
    const { store, owner, seller, mug } = await openDay("003-owner-day");
    const ownerDesk = await openAs(browser, store, owner);
    const sellerDesk = await openAs(browser, store, seller);
    try {
    const page = ownerDesk.page;
    const sellerPage = sellerDesk.page;
    const teapot = await createProduct(store, owner, { title: "Journey Teapot", price: 25.5, cost: 15, quantity: 10 });
    await apiOk(store, owner, "POST", "/admin/suppliers", { name: "Journey Supplier" });
    await apiOk(store, owner, "POST", "/admin/bank/start", { balance: 100 });
    await apiOk(store, owner, "POST", "/admin/stock/adjust",
      { variant_id: teapot.variantIds[0], quantity_delta: -1, reason: "damage_write_off", write_off_reason: "damaged" }, 200);
    const [m, t] = [mug.variantIds[0]!, teapot.variantIds[0]!];
    const dayBeforeSales = bakuDay();
    const sales: TillSale[] = [
      await counterSale(store, seller, [{ variant_id: m, quantity: 2, price: 12.35 }], "cash"), // 24.70
      await counterSale(store, seller, [{ variant_id: t, quantity: 1, price: 25.5 }], "card"), // 25.50
      await counterSale(store, seller, [{ variant_id: m, quantity: 1, price: 12.35 }, { variant_id: t, quantity: 1, price: 25.5 }], "cash"), // 37.85
    ];
    const [salesTotal, cashSales] = [sumAzn(sales.map((s) => s.total)), sumAzn(sales.filter((s) => s.method === "cash").map((s) => s.total))];
    expect([salesTotal, cashSales]).toEqual([88.05, 62.55]);

    await test.step("1. Open Today: KPI tiles and the work queue load; nothing is clipped at 1280×800 or 360 px", async () => {
      await page.goto("/admin");
      const salesTile = page.locator("main div").filter({ has: page.getByText("Sales today", { exact: true }) }).last();
      if (bakuDay() === dayBeforeSales) {
        await expect(salesTile).toContainText(`${salesTotal.toFixed(2)} AZN`, { timeout: 20_000 });
        await expect(page.getByText("3 at the till · 0 online")).toBeVisible();
      } else {
        // Run crossed Baku midnight between setup and Today; the sales now appear under Yesterday.
        await expect(salesTile).toContainText(`${salesTotal.toFixed(2)} AZN`, { timeout: 20_000 });
      }
      await expect(page.getByRole("region", { name: "Waiting for you" })).toBeVisible();
      expect(await noSidewaysScroll(page)).toBe(true);
      await page.setViewportSize({ width: 360, height: 800 });
      await expect(salesTile).toBeInViewport();
      await expect.poll(() => noSidewaysScroll(page)).toBe(true);
      await page.setViewportSize({ width: 1280, height: 800 });
    });

    await test.step("2. Create and confirm a goods receipt with cost and transport", async () => {
      await page.goto("/admin/receipts");
      await page.getByRole("button", { name: "New Receipt" }).click();
      const form = page.getByRole("dialog", { name: "New Receipt" });
      await form.getByRole("combobox", { name: "Supplier" }).selectOption({ label: "Journey Supplier" });
      await form.getByRole("spinbutton", { name: "Additional Costs (AZN)" }).fill("5");
      const grYearBefore = bakuYear();
      await form.getByRole("button", { name: "Save" }).click();
      const number = page.getByRole("heading", { level: 1, name: /^GR-/ });
      const grYearAfter = bakuYear();
      await expect(number).toHaveText(new RegExp(`^GR-(?:${grYearBefore}|${grYearAfter})-\\d{4}$`));
      const lookup = page.getByRole("combobox", { name: "Barcode, SKU or name..." });
      await lookup.fill("Journey Mug");
      await expect(page.getByRole("option", { name: /Journey Mug/ })).toBeVisible();
      await page.getByRole("spinbutton", { name: "Quantity", exact: true }).fill("10");
      await page.getByRole("spinbutton", { name: "Unit Cost", exact: true }).fill("7");
      await lookup.press("Enter");
      await expect(page.getByRole("row", { name: /Journey Mug .*70\.00 AZN/ })).toBeVisible();
      await page.getByRole("button", { name: "Post Receipt" }).click();
      await page.getByRole("dialog", { name: "Post Receipt" }).getByRole("button", { name: "Confirm" }).click();
      // Plain words on the posted receipt: 10 pcs at 7.00, and 7.50 once the 5.00 transport is spread over the line.
      await expect(page.getByRole("row", { name: /Journey Mug .*10 pcs 7\.00 AZN 70\.00 AZN 7\.50 AZN/ })).toBeVisible();
      const receipt = await store.db.from("goods_receipts").select("status")
        .eq("store_id", store.id).eq("receipt_number", (await number.textContent())!).single();
      expect(receipt.data?.status).toBe("posted");
      const moved = await store.db.from("stock_movements")
        .select("quantity_delta, stock_movement_costs ( unit_cost, total_cost, running_quantity, running_avg_cost )")
        .eq("variant_id", m).eq("reason", "goods_receipt").single();
      expect(moved.data).toMatchObject({ quantity_delta: 10,
        stock_movement_costs: [{ unit_cost: 7.5, total_cost: 75, running_quantity: 27, running_avg_cost: 6.5556 }] });
      // 20 − 3 sold + 10 received
      expect(Number((await store.db.from("product_variants").select("on_hand").eq("id", m).single()).data?.on_hand)).toBe(27);
    });

    await test.step("3. Change a product price in the products list", async () => {
      await page.goto("/admin/products");
      const row = page.getByRole("row", { name: /Journey Mug/ });
      await row.getByRole("button", { name: "12.35" }).click();
      await row.getByRole("spinbutton").fill("13");
      await row.getByRole("spinbutton").press("Enter");
      await expect(row.getByRole("button", { name: "13.00" })).toBeVisible();
      await expect(page.getByRole("status").filter({ hasText: "13.00" }), "a short confirmation shows the new price")
        .toBeVisible({ timeout: 3_000 });
      expect(Number((await store.db.from("product_variants").select("price").eq("id", m).single()).data?.price)).toBe(13);
      const lines = await store.db.from("counter_sale_lines").select("list_unit_price, charged_unit_price").eq("variant_id", m);
      expect(lines.data).toEqual(Array(2).fill({ list_unit_price: 12.35, charged_unit_price: 12.35 }));
    });

    await test.step("4. Open Money and the counter sales of today: sales, cash, card and bank agree to the qəpik", async () => {
      await page.goto("/admin/money");
      const monthSales = termValue(page.getByRole("region", { name: "This month" }), "Sales");
      if (bakuDay().slice(0, 7) === dayBeforeSales.slice(0, 7)) {
        await expect(monthSales).toHaveText("88.05 AZN");
      } else {
        // Run crossed a Baku month boundary mid-test; "This month" reset while till/bank/7-day totals stay exact.
        await expect(monthSales).toHaveText(/^(88\.05|0\.00) AZN$/);
      }
      await expect(page.getByRole("link", { name: "In the till 112.55 AZN" })).toBeVisible(); // 50.00 + 62.55 cash
      await expect(page.getByRole("link", { name: "Card money on its way to the bank 25.50 AZN" })).toBeVisible();
      const bank = page.getByRole("region", { name: "Bank" });
      await expect(termValue(bank, "Should be in the bank")).toHaveText("100.00 AZN");
      await expect(termValue(bank, "Card money on its way")).toHaveText("25.50 AZN");
      await expect(termValue(bank, "Once everything arrives")).toHaveText("125.50 AZN");
      await page.goto("/admin/counter/sales");
      for (const s of sales) {
        await expect(page.getByRole("row", { name: new RegExp(`^#${s.sale_number} .*Jrn Seller ${s.total.toFixed(2)} AZN Completed`) })).toBeVisible();
      }
      await page.goto("/admin/cash");
      await expect(page.locator("main p").filter({ has: page.getByText("Expected cash", { exact: true }) })).toContainText("112.55 AZN");
      await expect(termValue(page.locator("main"), "Cash sales")).toHaveText(`+${cashSales.toFixed(2)} AZN`);
    });

    await test.step("5. Close the till by denominations with a 6 AZN difference: it waits for the owner, then the day is locked", async () => {
      await sellerPage.goto("/admin/cash");
      await expect(sellerPage.getByRole("group", { name: "Notes and coins" })).toBeVisible({ timeout: 20_000 });
      await expect(sellerPage.getByText("Expected cash")).toHaveCount(0); // blind: nothing expected before the count
      for (const attempt of [1, 2]) {
        for (const label of ["100 AZN", "5 AZN", "1 AZN", "50 qəpik", "5 qəpik"]) await sellerPage.getByLabel(label, { exact: true }).fill("1");
        await expect(sellerPage.getByText("You counted:")).toContainText("106.55 AZN");
        await sellerPage.getByRole("button", { name: "Save the count" }).click();
        await expect(sellerPage.getByText(attempt === 1 ? "Count the cash once more." : "The difference is still there.", { exact: false })).toBeVisible();
      }
      await expect(termValue(sellerPage.locator("main"), "Difference")).toHaveText("-6.00 AZN");
      await sellerPage.getByLabel("Reason for the difference").fill("Six manat short, owner to check");
      await sellerPage.getByRole("button", { name: "Close the cash box" }).click();
      await expect(sellerPage.getByText("The difference is over 5 AZN, so it is awaiting approval.", { exact: false })).toBeVisible();
      const waiting = await lastClose(store);
      expect(waiting).toMatchObject({ needs_owner: true, approved_at: null, difference: -6, counted_amount: 106.55, expected_amount: 112.55, closed_by: seller.userId });

      await page.goto("/admin/cash/history");
      await page.getByRole("button", { name: "Approve", exact: true }).click();
      await page.getByRole("dialog", { name: "Approve this close?" }).getByRole("button", { name: "Confirm" }).click();
      await expect(page.getByRole("row", { name: /Close Jrn Seller .*-6\.00 AZN .*Approved$/ })).toBeVisible();
      expect(await lastClose(store)).toMatchObject({ needs_owner: true, approved_by: owner.userId, approved_at: expect.any(String) });
      // The closed period takes no second close and no second approval; the next one opens with what was kept.
      const again = await apiAs(store, seller, "POST", "/admin/cash/closes", { period_close_id: waiting.prev_close_id, kept_amount: 106.55, reason: "again" });
      expect(again).toMatchObject({ status: 409, body: { error: "cash_period_closed" } });
      const reapprove = await apiAs(store, owner, "POST", `/admin/cash/closes/${waiting.id}/approve`, {});
      expect(reapprove).toMatchObject({ status: 409, body: { error: "cash_close_not_approvable" } });
      const box = await apiAs<Record<string, unknown>>(store, owner, "GET", "/admin/cash/box");
      expect(box.body).toMatchObject({ period_close_id: waiting.id, opening: 106.55, expected: 106.55 });
    });

    await test.step("6. Open Reports for 7 days: today's sales and losses appear; average basket is owner-only", async () => {
      await page.goto("/admin/reports");
      await page.getByRole("button", { name: "7 days", exact: true }).click();
      await expect(page.getByRole("button", { name: "7 days", exact: true })).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByText("Average basket")).toBeVisible();
      // Reports counts orders only and points to Money for till sales; the 7-day till sales live on Money › Profit.
      await page.goto("/admin/money/profit");
      await page.getByRole("button", { name: "7 days", exact: true }).click();
      await expect(termValue(page.getByRole("region", { name: "Where the money went" }), "Sales")).toHaveText("88.05 AZN");
      await page.goto("/admin/reports/losses");
      await expect(page.getByRole("table", { name: "Period totals by kind" }).getByRole("row", { name: "Write-off Damaged 1 15.00 AZN" })).toBeVisible();
      expect((await apiAs(store, seller, "GET", "/admin/dashboard/summary")).status).toBe(403);
      await sellerPage.goto("/admin/reports");
      await expect(sellerPage.getByText("This section is for administrators only")).toBeVisible({ timeout: 20_000 });
    });
    } finally {
      await ownerDesk.context.close();
      await sellerDesk.context.close();
      await store.remove();
    }
  });

  test("failure branch: a difference over 5 AZN waits for the owner; a closed day is not edited, a later void lands today", async () => {
    const { store, owner, seller, mug } = await openDay("003-closed-day");
    try {
    const sale = await counterSale(store, seller, [{ variant_id: mug.variantIds[0]!, quantity: 2, price: 12.35 }], "cash");
    // Expected 74.70: a count 5.00 short stands at once; the next period (69.70 kept) counted 5.01 short waits.
    const atLimit = await blindClose(store, seller, 69.7, "five short");
    expect(atLimit).toMatchObject({ difference: -5, needs_owner: false });
    const over = await blindClose(store, seller, 64.69, "five and a qəpik short");
    expect(over).toMatchObject({ difference: -5.01, needs_owner: true });
    await apiOk(store, owner, "POST", `/admin/cash/closes/${over.id}/approve`, { note: "checked" }, 200);

    const edit = await store.db.from("cash_closes").update({ counted_amount: 74.7 }).eq("id", atLimit.id);
    expect(edit.error?.message).toMatch(/never changed/);
    const reclose = await apiAs(store, seller, "POST", "/admin/cash/closes", { period_close_id: atLimit.period_close_id, kept_amount: 74.7 });
    expect(reclose).toMatchObject({ status: 409, body: { error: "cash_period_closed" } });
    // #825, owner Dec 28: a void after the close is allowed, lands in the open till; closed periods keep their figures.
    const closes = () => store.db.from("cash_closes").select("id, expected_amount, counted_amount, difference").in("id", [atLimit.id, over.id]).order("id");
    const before = (await closes()).data;
    const voided = await apiAs(store, owner, "POST", `/admin/counter/sales/${sale.id}/void`, { reason: "after close" });
    expect(voided.status, JSON.stringify(voided.body)).toBe(200);
    expect((await store.db.from("counter_sales").select("status").eq("id", sale.id).single()).data?.status).toBe("voided");
    expect((await closes()).data).toEqual(before);
    const box = await apiAs<{ period: { sales_cash: number } }>(store, owner, "GET", "/admin/cash/box");
    expect(box.body.period.sales_cash).toBe(-24.7);
    } finally {
      await store.remove();
    }
  });
});
