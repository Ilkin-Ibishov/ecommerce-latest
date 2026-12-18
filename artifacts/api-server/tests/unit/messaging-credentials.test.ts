import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { randomBytes } from "node:crypto";

const db = vi.hoisted(() => ({
  creds: null as Record<string, unknown> | null,
  site: { store_name: { az: "Mağaza B", en: "", ru: "" }, contact: { phone: "+994551234567" } } as Record<string, unknown> | null,
  credFilters: [] as Array<[string, unknown]>,
}));

vi.mock("../../src/lib/supabase", () => {
  const builder = (table: string) => {
    const b: Record<string, unknown> = {
      select: () => b,
      eq: (c: string, v: unknown) => {
        if (table === "messaging_credentials") db.credFilters.push([c, v]);
        return b;
      },
      maybeSingle: async () => ({ data: table === "messaging_credentials" ? db.creds : db.site, error: null }),
    };
    return b;
  };
  return { getAdminSupabase: () => ({ from: builder }), getSupabase: () => ({}) };
});

import { encryptToken, decryptToken, resolveCredentials } from "../../src/lib/messaging-credentials";
import { sendWhatsAppOTP } from "../../src/lib/whatsapp";

const STORE_B = "00000000-0000-4000-8000-00000000000b";

beforeEach(() => {
  vi.stubEnv("MESSAGING_CREDENTIALS_KEY", randomBytes(32).toString("base64"));
  vi.stubEnv("ULTRAMSG_INSTANCE", "");
  vi.stubEnv("ULTRAMSG_TOKEN", "");
  db.creds = null;
  db.credFilters = [];
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("per-store messaging credentials", () => {
  it("encrypts and decrypts, and a tampered tag fails", () => {
    const { ciphertext, iv, tag } = encryptToken("secret-token-1234");
    expect(ciphertext.toString("utf8")).not.toContain("secret");
    expect(decryptToken(ciphertext, iv, tag)).toBe("secret-token-1234");
    const bad = Buffer.from(tag);
    bad[0] ^= 1;
    expect(() => decryptToken(ciphertext, iv, bad)).toThrow();
  });

  it("uses the store's own row, filtered by store and provider", async () => {
    const e = encryptToken("store-token-9999");
    db.creds = {
      instance_id: "instB",
      token_ciphertext: `\\x${e.ciphertext.toString("hex")}`,
      token_iv: `\\x${e.iv.toString("hex")}`,
      token_tag: `\\x${e.tag.toString("hex")}`,
    };
    vi.stubEnv("ULTRAMSG_INSTANCE", "platform");
    vi.stubEnv("ULTRAMSG_TOKEN", "platform-token");
    expect(await resolveCredentials(STORE_B)).toEqual({ instanceId: "instB", token: "store-token-9999", source: "store" });
    expect(db.credFilters).toContainEqual(["store_id", STORE_B]);
  });

  it("falls back to the platform env, then to nothing", async () => {
    vi.stubEnv("ULTRAMSG_INSTANCE", "platform");
    vi.stubEnv("ULTRAMSG_TOKEN", "platform-token");
    expect((await resolveCredentials(STORE_B))?.source).toBe("platform");
    vi.stubEnv("ULTRAMSG_INSTANCE", "");
    expect(await resolveCredentials(STORE_B)).toBeNull();
  });

  it("sends through the store's instance and names the store in the message", async () => {
    const e = encryptToken("store-token-9999");
    db.creds = {
      instance_id: "instB",
      token_ciphertext: `\\x${e.ciphertext.toString("hex")}`,
      token_iv: `\\x${e.iv.toString("hex")}`,
      token_tag: `\\x${e.tag.toString("hex")}`,
    };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ sent: "true" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const res = await sendWhatsAppOTP(STORE_B, "+994550000009", "123456");
    expect(res.ok).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { body: string }];
    expect(url).toBe("https://api.ultramsg.com/instB/messages/chat");
    expect(init.body).toContain("Mağaza B");
    expect(init.body).not.toContain("ILK Electronics");
    vi.unstubAllGlobals();
  });

  it("in production with no credentials it refuses instead of mock-sending", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendWhatsAppOTP(STORE_B, "+994550000009", "123456")).toEqual({ ok: false, error: "messaging_unavailable" });
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
