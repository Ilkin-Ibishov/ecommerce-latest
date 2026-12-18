import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@workspace/supabase-types";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";

const BASE_URL = process.env.API_URL || "http://localhost:5000";
const SUPABASE_URL = process.env.SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY!;

const admin: SupabaseClient<Database> = createClient<Database>(
  SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  {
    global: { headers: { "x-store-id": "00000000-0000-4000-8000-000000000001" } },
    auth: { autoRefreshToken: false, persistSession: false },
  },
);

function authedAnonClient(accessToken: string): SupabaseClient<Database> {
  return createClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

describe("SEC-005 RLS integration: audit_log admin/non-admin access decisions", () => {
  let session: AuthSession;
  const phone = generatePhone();
  const auditSentinelIds = new Set<string>();

  beforeAll(async () => {
    session = await loginTestUser(BASE_URL, phone);
    await admin.from("users").update({ role: "customer" }).eq("id", session.userId);
  });

  afterAll(async () => {
    if (auditSentinelIds.size > 0) {
      await admin.from("audit_log").delete().in("id", Array.from(auditSentinelIds));
    }
    if (session?.userId) {
      await admin.from("users").update({ role: "customer" }).eq("id", session.userId);
      await cleanupTestUser(session.userId);
    }
  });

  it("denies customer reads and permits admin reads on audit_log", async () => {
    const marker = `sec005-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const { data: seeded, error: seedErr } = await admin
      .from("audit_log")
      .insert({ action: marker, entity: "sec005_probe", actor_id: session.userId })
      .select("id")
      .single();
    if (seedErr || !seeded) throw new Error(`[SEC-005] audit_log seed failed: ${seedErr?.message}`);
    auditSentinelIds.add(seeded.id);

    await admin.from("users").update({ role: "customer" }).eq("id", session.userId);
    const asCustomer = authedAnonClient(session.accessToken);
    const { data: customerView, error: ce } = await asCustomer
      .from("audit_log")
      .select("id")
      .eq("id", seeded.id);
    expect(ce).toBeNull();
    expect(customerView ?? []).toEqual([]);

    await admin.from("users").update({ role: "admin" }).eq("id", session.userId);
    const asAdmin = authedAnonClient(session.accessToken);
    const { data: adminView, error: ae } = await asAdmin
      .from("audit_log")
      .select("id")
      .eq("id", seeded.id);
    expect(ae).toBeNull();
    expect((adminView ?? []).map((r) => r.id)).toContain(seeded.id);

    await admin.from("users").update({ role: "customer" }).eq("id", session.userId);
  });
});
