/**
 * TestMu TC-123 / JRN-007: a new shop owner starts a trial, sets up the shop and pays for a plan (personas: owner,
 * platform admin). Guards #758. Rules: docs/rules/07-plans-and-trial.md.
 * Sign-up and the platform owner's confirmation need API settings the local stack and CI leave out (PLATFORM_DOMAIN,
 * a control-plane session or service token); see tests/helpers/journey-signup.ts for how the journey stands in for them.
 */
import type { Page } from "@playwright/test";
import { test, expect } from "../../helpers/journey-test";
import { generatePhone } from "../../../../api-server/tests/helpers/isolation";
import { apiAs, bindStore, knownBug, useSession } from "../../helpers/journey-store";
import { createSignedUpStore, confirmPlanPayment, openLanding, type SignedUpStore } from "../../helpers/journey-signup";
import { formatDate } from "../../../src/lib/format-date";

const DAY = 86_400_000;
const stamp = () => Date.now().toString(36).slice(-6);

interface PlanOverview { state: string; plan: string | null; paid_until: string | null; trial_ends_at: string; pending_invoice: { id: string; status: string; claim_deadline: string | null } | null }
const planOf = async (s: SignedUpStore) =>
  (await apiAs<{ data: PlanOverview }>(s.store, s.owner, "GET", "/admin/plan")).body.data;

const checklistItem = (page: Page, label: string) =>
  page.getByRole("region", { name: "Get your store ready" }).getByRole("listitem").filter({ hasText: label });

test.describe("JRN-007 new shop: trial, set-up, plan payment", () => {
  test("owner signs up, sets up the shop, pays; platform admin confirms", async ({ page, context }) => {
    const phone = generatePhone();
    const shopName = `Yeni Mağaza ${stamp()}`;
    const productTitle = `Ilk mehsul ${stamp()}`;
    let shop!: SignedUpStore;

    await test.step("1. Read the landing page and sign up with phone and password", async () => {
      await openLanding(page);
      const main = page.getByRole("main");
      // Landing copy: phone + password panel sign-in, own domain only on Pro, a 14-day trial.
      await expect(main).toContainText("panelə telefon və parolla girin");
      await expect(main).toContainText("Pro paketində öz domeninizi");
      await expect(main).toContainText("14 gün pulsuz sınaq");
      const form = page.locator("form#su");
      await form.getByLabel("Mağaza adı").fill(shopName);
      await form.getByLabel("WhatsApp nömrəsi").fill(phone);
      await form.getByRole("checkbox").check();
      await form.getByRole("button", { name: "Kodu göndər" }).click();
      await expect(form.getByRole("status")).toHaveText("Kod WhatsApp-a göndərildi.");
      await expect(form.getByLabel("Təsdiq kodu")).toBeVisible();
      await expect(form.getByRole("button", { name: "Mağazanı yarat" })).toBeVisible();

      shop = await createSignedUpStore("007", phone, shopName);
      const { data: row } = await shop.store.db.from("stores").select("trial_ends_at, created_at").eq("id", shop.store.id).single();
      expect(Math.round((Date.parse(row!.trial_ends_at!) - Date.parse(row!.created_at)) / DAY)).toBe(14);
      const trial = await apiAs<{ data: { state: string; days_left: number } }>(shop.store, shop.owner, "GET", "/admin/trial");
      expect(trial.body.data).toMatchObject({ state: "active", days_left: 14 });
      await bindStore(context, shop.store);
      await useSession(context, shop.owner);
    });

    await test.step("2. Fill shop settings, add a Baku delivery method and a first product with cost", async () => {
      await page.goto("/admin/settings");
      await page.getByRole("button", { name: "Identity & Contact" }).click();
      await page.getByLabel("Store Name (AZ)").fill(`${shopName} Bakı`);
      await page.getByLabel("Phone", { exact: true }).fill(phone);
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expect(page.getByText("Everything is saved")).toBeVisible();
      const { data: settings } = await shop.store.db.from("site_settings").select("store_name, contact").eq("store_id", shop.store.id).single();
      expect(settings).toMatchObject({ store_name: { az: `${shopName} Bakı` }, contact: { phone } });

      await page.getByRole("button", { name: "Delivery", exact: true }).click();
      const methods = page.getByTestId("delivery-methods");
      await methods.getByRole("button", { name: "Add method" }).click();
      await methods.getByLabel("Name").fill("Bakı kuryer");
      await methods.getByLabel("Price (AZN)").fill("5");
      await methods.getByRole("checkbox", { name: "Bakı", exact: true }).check();
      await methods.getByRole("button", { name: "Save", exact: true }).click();
      await expect(methods.getByText("Bakı kuryer")).toBeVisible();
      const { data: method } = await shop.store.db.from("delivery_methods")
        .select("price, reach_all, is_active, delivery_method_cities(city)").eq("store_id", shop.store.id).single();
      expect(method).toMatchObject({ price: 5, reach_all: false, is_active: true, delivery_method_cities: [{ city: "Bakı" }] });

      // Every product sits in one category (rules §2) and a new shop has none, so the owner makes one first.
      await page.goto("/admin/categories");
      await page.getByRole("button", { name: "New Category" }).click();
      await page.getByLabel("Title (az)").fill("Hədiyyələr");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByRole("cell", { name: "Move \"Hədiyyələr\" up", exact: false })).toBeVisible();

      await page.goto("/admin/products/new");
      await page.getByLabel("Name", { exact: true }).fill(productTitle);
      await page.getByText("Hədiyyələr", { exact: true }).click(); // the radio is sr-only inside its label chip
      await page.getByLabel("Selling price").fill("25");
      await page.getByLabel("Cost price (opening average)").fill("12.5");
      await page.getByLabel("Opening stock").fill("10");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page).not.toHaveURL(/\/admin\/products\/new$/);
      const { data: product } = await shop.store.db.from("products")
        .select("id, status, product_categories(categories(slug)), product_variants(price, on_hand, variant_costs(cost_price))").eq("store_id", shop.store.id).single();
      expect(product).toMatchObject({
        status: "active",
        product_categories: [{ categories: { slug: expect.any(String) } }],
        product_variants: [{ price: 25, on_hand: 10, variant_costs: [{ cost_price: 12.5 }] }],
      });

      await page.goto("/admin");
      await expect(checklistItem(page, "Add your first product")).toContainText("Done");
      await expect(checklistItem(page, "The store is open")).toContainText("Done");
      // The case expects the delivery step to tick too; the API keeps it "not_available".
      await knownBug("#822", () => expect(checklistItem(page, "Delivery methods")).toContainText("Done", { timeout: 2_000 }));
    });

    await test.step("3. Open the shop's storefront address", async () => {
      await page.goto("/az");
      await expect(page.getByRole("banner")).toContainText(`${shopName} Bakı`);
      await page.getByRole("banner").getByRole("link", { name: "Məhsullar" }).click();
      await page.getByRole("link", { name: productTitle }).first().click();
      await page.getByRole("button", { name: /səbətə/i }).first().click();
      await expect(page.getByRole("banner").getByRole("button", { name: "Səbət", exact: true })).toHaveText("1");
    });

    await test.step("4. Request a plan invoice and press \"I paid\"", async () => {
      await page.goto("/admin/plan");
      const choose = page.getByRole("button", { name: "Choose this plan" });
      await page.locator("div").filter({ has: page.getByRole("heading", { name: "Start", level: 3 }) }).filter({ has: choose })
        .last().getByRole("button", { name: "Choose this plan" }).click();
      const invoicePanel = page.getByRole("region", { name: "Payment: Start, / month" });
      await expect(invoicePanel).toContainText("19.00 AZN");
      await invoicePanel.getByRole("button", { name: "I paid" }).click();
      await expect(page.getByText("Noted. The transfer is being checked.")).toBeVisible();
      await expect(page.getByRole("button", { name: "I paid" })).toHaveCount(0);

      const { data: invoice } = await shop.store.db.from("store_plan_invoices")
        .select("id, plan, billing_interval, amount, status, claimed_at").eq("store_id", shop.store.id).single();
      expect(invoice).toMatchObject({ plan: "start", billing_interval: "monthly", amount: 19, status: "claimed" });
      const plan = await planOf(shop);
      // Grace: three days after the cover the trial already gives, counted once; a second "I paid" is refused.
      expect(Date.parse(plan.pending_invoice!.claim_deadline!)).toBe(Date.parse(plan.trial_ends_at) + 3 * DAY);
      expect((await apiAs(shop.store, shop.owner, "POST", `/admin/plan/invoices/${invoice!.id}/paid`)).status).toBe(409);
      expect((await planOf(shop)).pending_invoice!.claim_deadline).toBe(plan.pending_invoice!.claim_deadline);
      expect(plan.state).not.toBe("paused");
      const open = await apiAs<{ paused: boolean }>(shop.store, null, "GET", `/public/store-by-host?host=${shop.store.host}`);
      expect(open.body).toMatchObject({ status: "active", paused: false });
    });

    await test.step("5. As platform admin, confirm the payment", async () => {
      const { data: invoice } = await shop.store.db.from("store_plan_invoices").select("id").eq("store_id", shop.store.id).single();
      const paid = await confirmPlanPayment(shop.store, invoice!.id);
      const end = new Date(paid.period_start);
      end.setUTCMonth(end.getUTCMonth() + 1);
      expect(Date.parse(paid.period_start)).toBe(Date.parse(paid.decided_at));
      expect(Date.parse(paid.period_end)).toBe(end.getTime());
      const plan = await planOf(shop);
      expect(plan).toMatchObject({ state: "paid", plan: "start", pending_invoice: null });
      expect(Date.parse(plan.paid_until!)).toBe(end.getTime());
      await page.goto("/admin/plan");
      await expect(page.getByText(`Start is paid until ${formatDate(paid.period_end)}`)).toBeVisible();
      await expect(page.getByText("Current plan")).toBeVisible();
    });
  });

  test("failure branch: seat limit names the plan, own domain needs Pro", async () => {
    const shop = await createSignedUpStore("007f", generatePhone(), "Limit Mağaza");
    const domain = { hostname: `shop-${stamp()}.example.com` };
    // Trial: the Business limits and no own domain.
    const trialDomain = await apiAs(shop.store, shop.owner, "POST", "/admin/domain", domain);
    expect(trialDomain).toMatchObject({ status: 403, body: { error: "plan_required", reason: "own_domain_pro_only" } });

    const chosen = await apiAs<{ data: { invoice: { id: string } } }>(shop.store, shop.owner, "POST", "/admin/plan/choose", { plan: "start", interval: "monthly" });
    await confirmPlanPayment(shop.store, chosen.body.data.invoice.id);
    for (const role of ["staff", "courier"] as const) {
      const added = await apiAs(shop.store, shop.owner, "POST", "/admin/users", { phone: generatePhone(), full_name: `${role} e2e`, role });
      expect(added.status).toBe(201);
    }
    const third = await apiAs(shop.store, shop.owner, "POST", "/admin/users", { phone: generatePhone(), full_name: "third", role: "staff" });
    expect(third).toMatchObject({ status: 403, body: { reason: "plan_limit", resource: "staff_seats", limit: 2, usage: 2, plan: "start" } });
    const { count } = await shop.store.db.from("users").select("id", { count: "exact", head: true })
      .eq("store_id", shop.store.id).in("role", ["staff", "courier"]);
    expect(count).toBe(2);

    const startDomain = await apiAs(shop.store, shop.owner, "POST", "/admin/domain", domain);
    expect(startDomain).toMatchObject({ status: 403, body: { error: "plan_required", reason: "own_domain_pro_only", plan: "start" } });
    const { count: domains } = await shop.store.db.from("store_domains").select("id", { count: "exact", head: true }).eq("store_id", shop.store.id);
    expect(domains).toBe(1);
  });
});
