import { test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { createServerClient } from "@supabase/ssr";
import { createTestStore, loginStoreUser, type StoreUserRole, type TestStore } from "../../../api-server/tests/helpers/test-store";
import type { AuthSession } from "../../../api-server/tests/helpers/auth";
import { DEFAULT_PAYMENT_METHODS } from "../../../api-server/src/lib/platform/provision";

/**
 * Journey E2E (docs/tests/test-bank.md, folder 12): every journey runs in a store of its own, so the journeys run in
 * parallel, a rerun on the same database starts clean, and a store-wide setting one journey changes never reaches
 * another. The browser stays on localhost; `bindStore` points its API and database calls at the journey's store, the
 * way a store's own domain does in production (the API by `X-Store-Host`, row-level security by `x-store-id`).
 */
export const API_ORIGIN = process.env.API_ORIGIN ?? "http://localhost:5000";

function supabaseUrl(): string {
  const url = process.env.SUPABASE_URL;
  if (!url) throw new Error("SUPABASE_URL is needed for journey E2E (local stack, see test.yml integration-e2e)");
  return url;
}

/**
 * A journey's store with what provisioning gives a real shop (lib/platform/provision-steps.ts): the till's payment
 * methods (every sale leg points to one, counter_sale_payments_method_fkey) and the site_settings row. Without that row
 * the API answers defaults with no `updated_at`, the shop window's settings cache rejects them on the next full load and
 * keeps built-in defaults for five minutes, so a store-level switch such as the gift module never reaches the checkout.
 */
export async function createJourneyStore(label: string, shopName = `Jrn ${label}`): Promise<TestStore> {
  const store = await createTestStore(`jrn-${label}`);
  const methods = await store.db.from("payment_methods").upsert(
    DEFAULT_PAYMENT_METHODS.map((m) => ({ ...m, active: true, store_id: store.id })), { onConflict: "store_id,code", ignoreDuplicates: true });
  if (methods.error) throw new Error(`[createJourneyStore] payment_methods: ${methods.error.message}`);
  const settings = await store.db.from("site_settings").insert({
    store_id: store.id,
    store_name: { az: shopName, ru: shopName, en: shopName },
    contact: { email: "", phone: "+994124000000", address: "", social_links: {} },
  });
  if (settings.error) throw new Error(`[createJourneyStore] site_settings: ${settings.error.message}`);
  return store;
}

/** Every request of the context goes to `store`: API calls carry its host, Supabase calls its id. */
export async function bindStore(context: BrowserContext, store: TestStore): Promise<void> {
  await context.route("**/api/**", (route) =>
    route.continue({ headers: { ...route.request().headers(), "x-store-host": store.host, "x-store-id": store.id } }),
  );
  await context.route(`${supabaseUrl()}/**`, (route) =>
    route.continue({ headers: { ...route.request().headers(), "x-store-id": store.id } }),
  );
  // The specs assert English admin labels (tests/helpers/admin-auth.ts does the same for the first store).
  await context.addInitScript(() => {
    try { localStorage.setItem("admin-locale", "en"); } catch { /* storage unavailable */ }
  });
}

export type JourneyRole = StoreUserRole;

/** Signs a new phone in to `store` through the API, gives it `role` and returns its session. */
export function createStoreUser(store: TestStore, role: JourneyRole, phone?: string): Promise<AuthSession> {
  return loginStoreUser(API_ORIGIN, store, role, phone);
}

/** Gives a journey user a display name, so lists and pickers show `<fullName>` instead of a dash. */
export async function nameUser(store: TestStore, session: AuthSession, fullName: string): Promise<void> {
  const { error } = await store.db.from("users").update({ full_name: fullName }).eq("id", session.userId);
  if (error) throw new Error(`[nameUser] ${error.message}`);
}

/** Short unique suffix for slugs, SKUs and test titles. */
export const stamp = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** The Asia/Baku calendar day `offset` days from `now`, as YYYY-MM-DD (all shop and delivery days are Baku days). */
export function bakuDay(offset = 0, now = new Date()): string {
  return new Date(now.getTime() + offset * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Baku" });
}

/** Milliseconds from `now` to the next Baku midnight (Asia/Baku is UTC+4 with no DST since 2016). */
export const msToBakuMidnight = (now = Date.now()) => 86_400_000 - ((now + 4 * 3_600_000) % 86_400_000);

/** The Asia/Baku calendar year at `now`, as YYYY. */
export const bakuYear = (now = new Date()) => bakuDay(0, now).slice(0, 4);

/**
 * Puts `session` into the browser the way the storefront's Supabase client keeps it (@supabase/ssr auth cookies), so
 * a journey opens signed in without typing a code. Sign-in itself is proven by the journeys that walk it.
 */
export async function useSession(context: BrowserContext, session: AuthSession, baseURL = process.env.BASE_URL || "http://localhost:3000"): Promise<void> {
  const cookies: { name: string; value: string }[] = [];
  const client = createServerClient(supabaseUrl(), process.env.SUPABASE_ANON_KEY!, {
    cookies: { getAll: () => [], setAll: (set) => set.forEach(({ name, value }) => cookies.push({ name, value })) },
  });
  const { error } = await client.auth.setSession({ access_token: session.accessToken, refresh_token: session.refreshToken });
  if (error) throw new Error(`[useSession] setSession: ${error.message}`);
  await context.addCookies(cookies.map((c) => ({ ...c, url: baseURL })));
}

/** Calls the API as `session` in `store`. */
export async function apiAs<T = unknown>(store: TestStore, session: AuthSession | null, method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
  const res = await fetch(`${API_ORIGIN}/api${path}`, {
    method,
    headers: {
      ...store.headers,
      "Content-Type": "application/json",
      ...(session ? { Authorization: `Bearer ${session.accessToken}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
}

/** `apiAs` that throws unless the API answered `expected`; returns the body. */
export async function apiOk<T = Record<string, unknown>>(
  store: TestStore, session: AuthSession, method: string, path: string, body?: unknown, expected: number | number[] = 201,
): Promise<T> {
  const res = await apiAs<T>(store, session, method, path, body);
  const allowed = Array.isArray(expected) ? expected : [expected];
  if (!allowed.includes(res.status)) throw new Error(`[${method} ${path}] ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

/**
 * A second browser context in the journey's store, signed in as `session`: the owner's desk next to the shopper or the
 * courier's phone. Desktop width by default, whatever the file's `test.use` viewport. The gift print-outs call
 * window.print(), which would block a headless page, so it does nothing. Confirm questions are accepted into `dialogs`.
 */
export async function openAs(
  browser: Browser, store: TestStore, session: AuthSession,
  opts: { viewport?: { width: number; height: number }; dialogs?: string[] } = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ viewport: opts.viewport ?? { width: 1280, height: 800 } });
  await bindStore(context, store);
  await useSession(context, session);
  await context.addInitScript(() => { window.print = () => undefined; });
  const page = await context.newPage();
  const dialogs = opts.dialogs;
  if (dialogs) page.on("dialog", (d) => { dialogs.push(d.message()); void d.accept(); });
  return { context, page };
}

/** On-hand stock of each variant as the database keeps it (rules §3), in the order given. */
export async function onHand(store: TestStore, variantIds: string[]): Promise<number[]> {
  const { data, error } = await store.db.from("product_variants").select("id, on_hand").in("id", variantIds);
  if (error || !data) throw new Error(`[onHand] ${error?.message}`);
  return variantIds.map((id) => Number(data.find((v) => v.id === id)?.on_hand));
}

/**
 * One check (one expectation) the case expects that fails today because of an open issue. The journey goes on and the test report gets a
 * `known-bug` note, so CI stays green on the steps that work. The day the check passes, the test fails and asks for a
 * plain assertion: a fixed bug is guarded from then on, and a known bug never hides silently. Each call names its issue.
 */
export async function knownBug(issue: `#${number}`, check: () => Promise<unknown>): Promise<void> {
  try {
    await check();
  } catch (err) {
    const why = (err instanceof Error ? err.message : String(err)).split("\n")[0];
    test.info().annotations.push({ type: "known-bug", description: `${issue}: ${why}` });
    console.warn(`known bug ${issue} still fails: ${why}`); // the github reporter shows no annotations
    return;
  }
  throw new Error(`${issue} passes now: make this check a plain assertion (and close ${issue} if it is fixed)`);
}
