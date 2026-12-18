import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@workspace/supabase-types";
import { loginTestUser, type AuthSession } from "./helpers/auth.js";
import { cleanupTestUser } from "./helpers/cleanup.js";
import { generatePhone } from "./helpers/isolation.js";

const BASE_URL = process.env.API_URL || "http://localhost:5000";
const SUPABASE_URL = process.env.SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY!;

describe("SEC-001 RLS integration: role immutable from the client", () => {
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

  function authedAnonClient(accessToken: string): SupabaseClient<Database> {
    return createClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }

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

  it("anon-key self-update of users.role is rejected at the RLS layer (42501)", async () => {
    await admin.from("users").update({ role: "customer" }).eq("id", session.userId);

    const anon = authedAnonClient(session.accessToken);
    const { data, error } = await anon
      .from("users")
      .update({ role: "admin" })
      .eq("id", session.userId)
      .select("id, role");

    const { data: persisted } = await admin
      .from("users")
      .select("role")
      .eq("id", session.userId)
      .single();

    expect(persisted?.role).toBe("customer");
    if (error) {
      expect(error.code).toBe("42501");
    } else {
      expect(data ?? []).toEqual([]);
    }
  });
});
