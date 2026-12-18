import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fc from "fast-check";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@workspace/supabase-types";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";

const BASE_URL = process.env.API_URL || "http://localhost:5000";
const SUPABASE_URL = process.env.SUPABASE_URL!;

function profileText(minLength: number, maxLength: number) {
  return fc
    .string({ minLength, maxLength })
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length >= Math.max(minLength, 1) && s.length <= maxLength);
}

describe("SEC-001/SEC-008 preservation: service-role, /api/profile, and signup", () => {
  let session: AuthSession;
  const phone = generatePhone();

  const admin: SupabaseClient<Database> = createClient<Database>(
    SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      global: { headers: { "x-store-id": "00000000-0000-4000-8000-000000000001" } },
      auth: { autoRefreshToken: false, persistSession: false },
    },
  );

  beforeAll(async () => {
    session = await loginTestUser(BASE_URL, phone);
    await admin.from("users").update({ role: "customer" }).eq("id", session.userId);
  });

  afterAll(async () => {
    if (session?.userId) {
      await admin.from("users").update({ role: "customer" }).eq("id", session.userId);
      await cleanupTestUser(session.userId);
    }
  });

  async function authedFetch(path: string, init?: RequestInit): Promise<Response> {
    return fetch(`${BASE_URL}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.accessToken}`,
        ...(init?.headers ?? {}),
      },
    });
  }

  it("service-role update of users.role persists (bypasses RLS)", async () => {
    const { error: upErr } = await admin
      .from("users")
      .update({ role: "admin" })
      .eq("id", session.userId)
      .select("id, role");
    expect(upErr).toBeNull();

    const { data: persisted } = await admin
      .from("users")
      .select("role")
      .eq("id", session.userId)
      .single();
    expect(persisted?.role).toBe("admin");

    await admin.from("users").update({ role: "customer" }).eq("id", session.userId);
  });

  it("service-role update of profile columns persists", async () => {
    const full_name = "Service Role Name";
    const default_address = "Service Role Address 123";

    const { data, error } = await admin
      .from("users")
      .update({ full_name, default_address })
      .eq("id", session.userId)
      .select("full_name, default_address")
      .single();

    expect(error).toBeNull();
    expect(data?.full_name).toBe(full_name);
    expect(data?.default_address).toBe(default_address);
  });

  it("legitimate customer {full_name, default_address} edit via /api/profile persists", async () => {
    const full_name = "Aysel Customer";
    const default_address = "Baku, Nizami küç. 10";

    await admin
      .from("users")
      .update({ full_name: "stale", default_address: "stale" })
      .eq("id", session.userId);

    const patchRes = await authedFetch("/api/profile", {
      method: "PATCH",
      body: JSON.stringify({ full_name, default_address }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as {
      full_name: string | null;
      default_address: string | null;
    };
    expect(patched.full_name).toBe(full_name);
    expect(patched.default_address).toBe(default_address);

    const getRes = await authedFetch("/api/profile");
    expect(getRes.status).toBe(200);
    const fetched = (await getRes.json()) as {
      full_name: string | null;
      default_address: string | null;
    };
    expect(fetched.full_name).toBe(full_name);
    expect(fetched.default_address).toBe(default_address);

    const { data: persisted } = await admin
      .from("users")
      .select("full_name, default_address")
      .eq("id", session.userId)
      .single();
    expect(persisted?.full_name).toBe(full_name);
    expect(persisted?.default_address).toBe(default_address);
  });

  it(
    "property: valid {full_name, default_address} edit round-trips through /api/profile",
    async () => {
      await fc.assert(
        fc.asyncProperty(
          profileText(1, 80),
          profileText(0, 120),
          async (full_name, default_address) => {
            const res = await authedFetch("/api/profile", {
              method: "PATCH",
              body: JSON.stringify({ full_name, default_address }),
            });
            expect(res.status).toBe(200);

            const get = await authedFetch("/api/profile");
            expect(get.status).toBe(200);
            const profile = (await get.json()) as {
              full_name: string | null;
              default_address: string | null;
            };
            expect(profile.full_name).toBe(full_name);
            expect(profile.default_address).toBe(default_address);
          },
        ),
        { numRuns: 5 },
      );
    },
    60_000,
  );

  it("fresh auth signup creates the public.users row via handle_new_user() definer trigger", async () => {
    const freshPhone = generatePhone();
    const fresh = await loginTestUser(BASE_URL, freshPhone);

    try {
      const { data: row, error } = await admin
        .from("users")
        .select("id, phone, role")
        .eq("id", fresh.userId)
        .single();

      expect(error).toBeNull();
      expect(row?.id).toBe(fresh.userId);
      expect(row?.role).toBe("customer");
    } finally {
      await cleanupTestUser(fresh.userId);
    }
  });
});
