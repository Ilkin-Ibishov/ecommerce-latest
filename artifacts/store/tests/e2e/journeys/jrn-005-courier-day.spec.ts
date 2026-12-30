/**
 * TestMu TC-121 / JRN-005 (persona courier): a courier delivers cash orders, fails one, the owner takes the goods
 * back and settles the courier's cash. Walks TC-21, TC-15, TC-29, TC-44, TC-59. Guards #783 (courier units list
 * refreshes at once after a receive). Rules: docs/rules/04-orders.md (couriers, failed attempts, cancel after a
 * failed attempt), 06-money.md (courier cash, debt limit 200 AZN), 03-stock.md (goods with the courier).
 */
import { test, expect } from "../../helpers/journey-test";
import { apiAs, bindStore, createJourneyStore, createStoreUser, onHand, openAs, useSession } from "../../helpers/journey-store";
import { openCashBox } from "../../helpers/journey-counter";
import { createProduct } from "../../helpers/journey-catalog";
import { cents } from "../../helpers/journey-money";
import {
  courierHolding, createCourier, deliverByApi, giveToCourier, placeCodOrder,
} from "../../helpers/journey-courier";

const PRICE = 12.35;

test.describe("JRN-005 courier day: deliver cash, fail one, return goods, settle cash", () => {
  test("courier delivers, fails one, owner receives the goods and settles the cash", async ({ page, context, browser }) => {
    const store = await createJourneyStore("courier-day");
    try {
    const owner = await createStoreUser(store, "admin");
    const seller = await createStoreUser(store, "staff");
    const courier = await createCourier(store, "Journey Courier A");
    const other = await createCourier(store, "Journey Courier B");
    const mug = await createProduct(store, owner, { title: "Courier Mug", price: PRICE, cost: 5, quantity: 20 });
    const variant = mug.variantIds[0]!;
    await openCashBox(store, owner, { "10": 5 });
    const order = (n: number, quantity: number, fee: string) =>
      placeCodOrder(store, owner, { product: mug, price: PRICE, quantity, fee, customerName: `Journey Customer ${n}` });
    const [o1, o2, o3, foreign] = [await order(1, 2, "5.00"), await order(2, 1, "4.25"), await order(3, 3, "5.00"), await order(4, 1, "3.00")];
    for (const o of [o1, o2, o3]) expect((await giveToCourier(store, owner, o.id, courier.userId)).status).toBe(200);
    expect((await giveToCourier(store, owner, foreign.id, other.userId)).status).toBe(200);
    expect(o1.total).toBe(29.7);

    // The courier walks on the primary `page` / `context` so weekly real-device runs exercise the phone.
    const asked: string[] = [];
    await bindStore(context, store);
    await useSession(context, courier);
    page.on("dialog", (d) => { asked.push(d.message()); void d.accept(); });
    await page.goto("/admin");
    const openOwner = async (path: string) => {
      const desk = await openAs(browser, store, owner);
      await desk.page.goto(path);
      return desk;
    };
    const stock = async () => (await onHand(store, [variant]))[0]!;
    const card = (o: { orderNumber: number }) => page.getByRole("article", { name: `#${o.orderNumber}` });

    await test.step("Sign in as the courier and open the assigned list", async () => {
      await expect(page.getByRole("heading", { name: "My deliveries" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Open deliveries (3)" })).toBeVisible();
      for (const o of [o1, o2, o3]) {
        await expect(card(o)).toBeVisible();
        await expect(card(o).getByRole("link", { name: `Call — ${o.customerName}` }))
          .toHaveAttribute("href", `tel:${o.customerPhone}`);
      }
      await expect(card(foreign)).toHaveCount(0);
      await expect(page.getByText(foreign.customerName)).toHaveCount(0);
    });

    await test.step("Mark order 1 delivered with cash taken", async () => {
      expect((await courierHolding(store, owner, courier.userId)).cents).toBe(0);
      await card(o1).getByRole("button", { name: "On my way" }).click();
      await card(o1).getByRole("button", { name: "Delivered", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Finished in the last 24 hours" })).toBeVisible();
      expect(asked).toEqual(["Did the customer take the order and pay 29.70 AZN?"]);
      await expect(page.getByRole("heading", { name: "Open deliveries (2)" })).toBeVisible();
      const { data } = await store.db.from("orders").select("status, total_azn").eq("id", o1.id).single();
      expect(data).toMatchObject({ status: "delivered" });
      const held = await courierHolding(store, owner, courier.userId);
      expect(held).toEqual({ cents: cents(o1.total), orderIds: [o1.id] });
      // Rules §4: a finished delivery stays on the list for 24 hours with the customer's phone hidden.
      const list = await apiAs<{ id: string; customer_phone: string | null }[]>(store, courier, "GET", "/courier/orders");
      expect(list.body.find((r) => r.id === o1.id)?.customer_phone).toBeNull();
    });

    await test.step("Mark order 2 as a failed attempt with a reason", async () => {
      await card(o2).getByRole("button", { name: "On my way" }).click();
      await card(o2).getByRole("button", { name: "Not delivered" }).click();
      await card(o2).getByLabel("Reason").selectOption({ label: "Customer not home" });
      await card(o2).getByRole("button", { name: "Record the attempt" }).click();
      await expect(card(o2).getByRole("button", { name: "Not delivered" })).toHaveCount(0);
      const attempts = async () => (await store.db.from("order_delivery_attempts")
        .select("attempt_no, reason").eq("order_id", o2.id).order("attempt_no")).data ?? [];
      expect(await attempts()).toEqual([{ attempt_no: 1, reason: "not_home" }]);
      // Attempts 2 and 3: the seller sends it out again, the courier fails again (through the API).
      for (const n of [2, 3]) {
        expect((await apiAs(store, seller, "POST", `/admin/orders/${o2.id}/redeliver`, {})).status).toBe(200);
        expect((await apiAs(store, courier, "POST", `/courier/orders/${o2.id}/status`, { status: "shipped" })).status).toBe(200);
        expect((await apiAs(store, courier, "POST", `/courier/orders/${o2.id}/attempts`, { reason: "no_answer" })).body)
          .toEqual({ attempt_no: n, max_attempts: 3 });
      }
      expect((await attempts()).map((a) => a.attempt_no)).toEqual([1, 2, 3]);
      const retry = await apiAs(store, seller, "POST", `/admin/orders/${o2.id}/redeliver`, {});
      expect(retry).toEqual({ status: 403, body: { error: "owner_only_after_attempts", code: "DL033" } });
      await page.getByRole("button", { name: "Refresh" }).click();
      await expect(card(o2).getByRole("button", { name: "On my way" })).toHaveCount(0);
    });

    await test.step("As owner, receive order 2's goods back from the courier", async () => {
      const cancel = await apiAs(store, owner, "POST", `/admin/orders/${o2.id}/failed-cancel`, { fault: "customer", reason: "Not home three times" });
      expect(cancel.status).toBe(200);
      const before = await stock();
      const desk = await openOwner("/admin/courier-units");
      try {
      const admin = desk.page;
      const row = admin.getByRole("row").filter({ hasText: `#${o2.orderNumber}` });
      await expect(row).toContainText(o2.customerName);
      await row.getByRole("button", { name: "Receive" }).click();
      await expect(row.getByLabel("Units")).toHaveValue(String(o2.quantity));
      await row.getByRole("button", { name: "Receive" }).click();
      // #783: the list changes at once, with no page reload.
      await expect(admin.getByRole("row").filter({ hasText: `#${o2.orderNumber}` })).toHaveCount(0);
      await expect(admin.getByText("No units are with a courier.")).toBeVisible();
      expect(await stock()).toBe(before + o2.quantity);
      const { data: bal } = await store.db.from("order_courier_balances")
        .select("received_quantity, outstanding_quantity").eq("item_id", o2.itemId).single();
      expect(bal).toEqual({ received_quantity: o2.quantity, outstanding_quantity: 0 });
      } finally {
        await desk.context.close();
      }
    });

    await test.step("As owner, settle the courier's cash", async () => {
      const boxBefore = await apiAs<{ expected: number }>(store, owner, "GET", "/admin/cash/box");
      const desk = await openOwner("/admin/cash/courier");
      try {
      const admin = desk.page;
      const held = admin.getByRole("region", { name: "Money couriers hold" });
      await expect(held).toContainText("Journey Courier A");
      await expect(held).toContainText("29.70 AZN");
      await admin.getByLabel("Courier", { exact: true }).selectOption({ label: "Journey Courier A" });
      await admin.getByRole("checkbox", { name: `In this hand-over: ${o1.customerName}` }).check();
      await expect(admin.getByText("Expected cash")).toContainText("29.70 AZN");
      await admin.getByLabel("Cash received from the courier (AZN)").fill(o1.total.toFixed(2));
      await admin.getByRole("button", { name: "Save the hand-over" }).click();
      await expect(admin.getByText("Hand-over saved.")).toBeVisible();
      expect((await courierHolding(store, owner, courier.userId)).cents).toBe(0);
      const debts = await apiAs<{ items: { courier_id: string; balance: number }[] }>(store, owner, "GET", "/admin/couriers/cash");
      expect(debts.body.items.find((c) => c.courier_id === courier.userId)?.balance).toBe(0);
      const { data: handovers } = await store.db.from("courier_handovers")
        .select("id, status, cash_amount, expected_cash, shortfall").eq("store_id", store.id).eq("courier_id", courier.userId);
      expect(handovers).toMatchObject([{ status: "confirmed", cash_amount: 29.7, expected_cash: 29.7, shortfall: 0 }]);
      const handover = handovers![0]!;
      const boxAfter = await apiAs<{ expected: number; period: { courier_cash: number } }>(store, owner, "GET", "/admin/cash/box");
      expect(cents(boxAfter.body.expected) - cents(boxBefore.body.expected)).toBe(cents(o1.total));
      expect(cents(boxAfter.body.period.courier_cash)).toBe(cents(o1.total));
      await expect.poll(async () => (await store.db.from("audit_log").select("action")
        .eq("entity_id", handover.id).eq("action", "record_courier_handover")).data?.length ?? 0).toBe(1);
      } finally {
        await desk.context.close();
      }
    });
    } finally {
      await store.remove();
    }
  });

  test("failure branch: another courier's order is refused; a courier over the debt limit gets no new cash order", async () => {
    const store = await createJourneyStore("courier-limit");
    try {
    const owner = await createStoreUser(store, "admin");
    const [courier, other] = [await createCourier(store, "Journey Courier A"), await createCourier(store, "Journey Courier B")];
    const box = await createProduct(store, owner, { title: "Courier Box", price: 105.5, cost: 40, quantity: 10 });
    const order = (n: number, quantity: number) =>
      placeCodOrder(store, owner, { product: box, price: 105.5, quantity, fee: "1.00", customerName: `Journey Limit ${n}` });

    await test.step("A second courier's order is refused to this courier by the API", async () => {
      const foreign = await order(1, 1);
      expect((await giveToCourier(store, owner, foreign.id, other.userId)).status).toBe(200);
      const list = await apiAs<{ id: string }[]>(store, courier, "GET", "/courier/orders");
      expect(list.body.map((o) => o.id)).not.toContain(foreign.id);
      const tries = [
        ["POST", "status", { status: "shipped" }], ["POST", "attempts", { reason: "not_home" }],
        ["PATCH", "note", { note: "mine now" }], ["POST", "pin", { lat: 40.4, lng: 49.8 }],
      ] as const;
      for (const [method, path, body] of tries) {
        const res = await apiAs(store, courier, method, `/courier/orders/${foreign.id}/${path}`, body);
        expect(res, `${method} ${path}`).toEqual({ status: 403, body: { error: "not_your_delivery", code: "DL030" } });
      }
      const { data } = await store.db.from("orders").select("status, courier_id, courier_note").eq("id", foreign.id).single();
      expect(data).toEqual({ status: "ready_for_dispatch", courier_id: other.userId, courier_note: null });
    });

    await test.step("A courier owing over 200 AZN is blocked from a new cash order", async () => {
      await openCashBox(store, owner, { "10": 1 });
      const big = await order(2, 2);
      expect(big.total).toBe(212);
      expect((await giveToCourier(store, owner, big.id, courier.userId)).status).toBe(200);
      await deliverByApi(store, courier, big.id);
      // The courier hands over nothing: the 212.00 AZN short becomes the courier's debt (rules §6).
      const handover = await apiAs<{ shortfall: number }>(store, owner, "POST", "/admin/courier-handovers", {
        courier_id: courier.userId, orders: [{ order_id: big.id, method: "cash" }], cash_amount: 0,
      });
      expect(handover).toMatchObject({ status: 201, body: { shortfall: 212 } });
      const debt = async () => (await apiAs<{ items: { courier_id: string; balance: number }[] }>(store, owner, "GET", "/admin/couriers/cash"))
        .body.items.find((c) => c.courier_id === courier.userId)?.balance;
      expect(await debt()).toBe(212);
      const next = await order(3, 1);
      expect(await giveToCourier(store, owner, next.id, courier.userId))
        .toEqual({ status: 409, body: { error: "courier_debt_over_limit", code: "ST145" } });
      const { data } = await store.db.from("orders").select("status, courier_id").eq("id", next.id).single();
      expect(data).toEqual({ status: "phone_verified", courier_id: null });
      // Down to the limit (not strictly over it) the courier takes cash orders again.
      const writeOff = await apiAs(store, owner, "POST", `/admin/couriers/${courier.userId}/debt-write-offs`, { amount: 12, reason: "Journey: part forgiven" });
      expect(writeOff.status).toBe(201);
      expect(await debt()).toBe(200);
      expect((await giveToCourier(store, owner, next.id, courier.userId)).status).toBe(200);
    });
    } finally {
      await store.remove();
    }
  });
});
