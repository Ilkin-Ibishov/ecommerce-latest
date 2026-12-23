import { getAdminSupabase } from "../supabase";
import { getControlPlaneSupabase } from "../control-plane-supabase";
import { defaultPagesExist, seedDefaultPages } from "./default-pages";
import { DEFAULT_PAYMENT_METHODS, ownerAuthEmail, type ProvisionStep, type StepImpl } from "./provision";
import { config } from "../config";

const db = () => getAdminSupabase() as any;

async function exists(table: string, filter: Record<string, unknown>): Promise<boolean> {
  let q = db().from(table).select("store_id", { head: true, count: "exact" });
  for (const [k, v] of Object.entries(filter)) q = q.eq(k, v);
  const { count, error } = await q;
  if (error) throw new Error(`${table}: ${error.message}`);
  return (count ?? 0) > 0;
}

function must(error: { message: string } | null, what: string): void {
  if (error) throw new Error(`${what}: ${error.message}`);
}

export function buildSteps(storeId: string): Record<ProvisionStep, StepImpl> {
  let signup: { phone: string; owner_name: string } | null = null;
  const loadSignup = async () => {
    if (signup) return signup;
    const { data, error } = await db().from("store_signups").select("phone, owner_name").eq("store_id", storeId).maybeSingle();
    must(error, "store_signups");
    if (!data) throw new Error("no store_signups row for this store");
    signup = data;
    return data as { phone: string; owner_name: string };
  };

  return {
    // Default rows every store needs. Explicit store_id and ON CONFLICT DO NOTHING keep reruns safe.
    seed: {
      isDone: async () =>
        (await exists("site_settings", { store_id: storeId })) &&
        (await exists("payment_methods", { store_id: storeId })) &&
        (await exists("payment_channels", { store_id: storeId, kind: "pos" })) &&
        (await exists("store_settings", { store_id: storeId, key: "brand_banner_enabled" })) &&
        (await defaultPagesExist(db(), storeId)),
      run: async () => {
        const s = await loadSignup();
        const { data: store } = await db().from("stores").select("slug").eq("id", storeId).single();
        const name = s.owner_name || store?.slug;
        must((await db().from("site_settings").upsert(
          { store_id: storeId, store_name: { az: name, ru: name, en: name } },
          { onConflict: "store_id", ignoreDuplicates: true })).error, "site_settings");
        must((await db().from("payment_methods").upsert(
          DEFAULT_PAYMENT_METHODS.map((m) => ({ ...m, active: true, store_id: storeId })),
          { onConflict: "store_id,code", ignoreDuplicates: true })).error, "payment_methods");
        if (!(await exists("payment_channels", { store_id: storeId, kind: "pos" }))) {
          const { error: chErr } = await db().from("payment_channels").insert({
            store_id: storeId,
            kind: "pos",
            label: "Kart terminalı",
            bank_name: "Kart terminalı",
            refund_returns_commission: false,
            active: true,
          });
          if (chErr && chErr.code !== "23505") must(chErr, "payment_channels");
        }
        must((await db().from("store_settings").upsert(
          { store_id: storeId, key: "brand_banner_enabled", value: "true", description: "Controls visibility of brand logo marquee on homepage" },
          { onConflict: "store_id,key", ignoreDuplicates: true })).error, "store_settings");
        await seedDefaultPages(db(), storeId);
      },
    },
    domain: {
      isDone: async () => {
        const { data } = await db().from("store_domains").select("verified_at").eq("store_id", storeId).eq("is_primary", true).maybeSingle();
        return Boolean(data?.verified_at);
      },
      run: async () => {
        throw new Error("no verified primary domain; add and verify one via /api/platform/store-domains");
      },
    },
    // Needs per-store identity (gap checklist 2.3/2.4). Refuses rather than guess when the database does not support it yet.
    owner: {
      isDone: async () => exists("users", { store_id: storeId, role: "admin" }),
      run: async () => {
        const s = await loadSignup();
        const { data, error } = await db().auth.admin.createUser({
          email: ownerAuthEmail(s.phone, storeId), email_confirm: true,
          user_metadata: { phone: s.phone },
          app_metadata: { store_id: storeId }, // handle_new_user reads the store from app metadata only (the server writes it)
        });
        must(error, "auth user");
        const id = data.user.id;
        const { data: row } = await db().from("users").select("store_id").eq("id", id).maybeSingle();
        if (row && row.store_id !== storeId) {
          throw new Error("identity not ready: handle_new_user assigned the default store (gap 2.3); stop and fix before activating");
        }
        must((await db().from("users").upsert(
          { id, store_id: storeId, phone: s.phone, full_name: s.owner_name }, { onConflict: "id" })).error, "users");
        // First admin of a new store: promotion goes through set_user_role (audit row, same as bootstrap).
        must((await db().rpc("set_user_role", { p_actor: id, p_user: id, p_role: "admin" })).error, "set_user_role");
      },
    },
    // Control-plane registry row linked by shared_store_id (design note §4). Name and email are derived: sign-up has no email.
    register: {
      isDone: async () => {
        const { data } = await (getControlPlaneSupabase() as any).from("stores").select("id").eq("shared_store_id", storeId).maybeSingle();
        return Boolean(data);
      },
      run: async () => {
        const s = await loadSignup();
        const { data: store } = await db().from("stores").select("slug").eq("id", storeId).single();
        const { data: dom } = await db().from("store_domains").select("hostname").eq("store_id", storeId).eq("is_primary", true).single();
        const platform = config.platformDomain?.trim().toLowerCase();
        if (!platform) throw new Error("PLATFORM_DOMAIN is not set");
        const api = config.publicApiUrl?.replace(/\/$/, "");
        if (!api) throw new Error("PUBLIC_API_URL is not set");
        must((await (getControlPlaneSupabase() as any).from("stores").insert({
          name: store.slug, name_normalized: store.slug.toLowerCase(), owner_name: s.owner_name,
          owner_email: `${store.slug}@stores.${platform}`,
          instance_url: `https://${dom.hostname}`, metrics_endpoint_url: `${api}/api/store-metrics`,
          per_store_credential_hash: "shared", shared_store_id: storeId,
          platform_status: "onboarding", subscription_status: "trialing",
        })).error, "control plane stores");
      },
    },
    // Data-level smoke test: everything the store needs exists and belongs to this store.
    smoke: {
      isDone: async () => false,
      run: async () => {
        const checks: Array<[string, Promise<boolean>]> = [
          ["site_settings", exists("site_settings", { store_id: storeId })],
          ["payment_methods", exists("payment_methods", { store_id: storeId })],
          ["admin user", exists("users", { store_id: storeId, role: "admin" })],
          ["control plane row", (getControlPlaneSupabase() as any).from("stores").select("id").eq("shared_store_id", storeId).maybeSingle().then((r: any) => Boolean(r.data))],
          ["verified domain", exists("store_domains", { store_id: storeId, is_primary: true }).then(Boolean)],
        ];
        for (const [name, p] of checks) if (!(await p)) throw new Error(`smoke failed: ${name} missing`);
      },
    },
    activate: {
      isDone: async () => {
        const { data } = await db().from("stores").select("status").eq("id", storeId).single();
        return data?.status === "active";
      },
      run: async () => {
        must((await db().from("stores").update({ status: "active" }).eq("id", storeId).eq("status", "provisioning")).error, "stores");
      },
    },
  };
}
