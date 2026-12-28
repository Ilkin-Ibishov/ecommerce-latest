import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { TestStore } from "../../../api-server/tests/helpers/test-store";
import type { AuthSession } from "../../../api-server/tests/helpers/auth";
import { trialEndsAt } from "../../../api-server/src/lib/trial";
import { renderLanding, type PlatformConfig } from "../../src/lib/landing/render-landing";
import { createJourneyStore, createStoreUser } from "./journey-store";

/**
 * Journey E2E for a new shop (JRN-007). The landing is a static page that `scripts/build-landing.ts` writes at build
 * time, so the dev server does not serve it: `openLanding` renders it with the same renderer and config and serves it at
 * /landing/, so the real copy and the real sign-up script run in the browser. Its API calls go to the same origin's /api
 * (the dev server's proxy, as the app's own calls do): Chrome refuses a served page's calls to another loopback port.
 */
export async function openLanding(page: Page, locale: "az" | "ru" = "az"): Promise<void> {
  const cfg = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "landing", "platform-config.json"), "utf8")) as PlatformConfig;
  const html = renderLanding(locale, { ...cfg, apiBase: "/api" });
  const path = locale === "az" ? "/landing/" : `/landing/${locale}/`;
  await page.route(`**${path}`, (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html }));
  await page.goto(path);
}

export interface SignedUpStore {
  store: TestStore;
  owner: AuthSession;
}

/**
 * A store as POST /public/signup leaves it once activation has run (routes/public-signup.ts, lib/platform/provision-steps.ts):
 * a verified host, the free trial from lib/trial.ts, the sign-up record, the seeded site_settings row (store name, default
 * colours) and the phone that signed up as its owner.
 * The local stack and CI run the API without PLATFORM_DOMAIN, where the sign-up itself answers 503, so the journey
 * starts from this state after walking the landing form as far as the code.
 */
export async function createSignedUpStore(label: string, phone: string, ownerName: string): Promise<SignedUpStore> {
  const store = await createJourneyStore(label);
  const trial = await store.db.from("stores").update({ trial_ends_at: trialEndsAt(new Date()).toISOString() }).eq("id", store.id);
  if (trial.error) throw new Error(`[createSignedUpStore] trial: ${trial.error.message}`);
  const signup = await store.db.from("store_signups").insert({
    store_id: store.id, phone, owner_name: ownerName, terms_accepted_at: new Date().toISOString(), terms_version: "e2e",
  });
  if (signup.error) throw new Error(`[createSignedUpStore] store_signups: ${signup.error.message}`);
  const name = { az: ownerName, ru: ownerName, en: ownerName };
  const seed = await store.db.from("site_settings").update({ store_name: name }).eq("store_id", store.id);
  if (seed.error) throw new Error(`[createSignedUpStore] site_settings: ${seed.error.message}`);
  const owner = await createStoreUser(store, "admin", phone);
  return { store, owner };
}

/**
 * The platform owner confirms a transfer. POST /platform/plan-invoices/:id/confirm needs a control-plane session or
 * PLATFORM_SCHEDULER_SECRET, neither of which the local stack has; the route only calls this database function
 * (lib/platform/plan-invoices.ts confirmInvoice), so the journey calls it the same way.
 */
export async function confirmPlanPayment(store: TestStore, invoiceId: string): Promise<{ period_start: string; period_end: string; decided_at: string }> {
  const { data, error } = await store.db.rpc("confirm_plan_invoice", { p_invoice_id: invoiceId, p_actor: "super_admin:e2e", p_now: new Date().toISOString() });
  if (error || !data) throw new Error(`[confirmPlanPayment] ${error?.message}`);
  return data as { period_start: string; period_end: string; decided_at: string };
}
