import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { randomBytes } from "node:crypto";

const db = vi.hoisted(() => ({
  evoCreds: null as Record<string, unknown> | null,
  umCreds: null as Record<string, unknown> | null,
  site: { store_name: { az: "Mağaza B", en: "", ru: "" }, contact: { phone: "+994551234567" } } as Record<string, unknown> | null,
  credFilters: [] as Array<[string, unknown]>,
}));

vi.mock("../../src/lib/supabase", () => {
  const builder = (table: string) => {
    const filters: Array<[string, unknown]> = [];
    const b: Record<string, unknown> = {
      select: () => b,
      eq: (c: string, v: unknown) => {
        if (table === "messaging_credentials") {
          db.credFilters.push([c, v]);
          filters.push([c, v]);
        }
        return b;
      },
      maybeSingle: async () => {
        if (table !== "messaging_credentials") return { data: db.site, error: null };
        const provider = filters.find(([c]) => c === "provider")?.[1];
        const status = filters.find(([c]) => c === "status")?.[1];
        if (provider === "evolution") {
          const row = db.evoCreds && (!status || db.evoCreds.status === status) ? db.evoCreds : null;
          return { data: row, error: null };
        }
        return { data: db.umCreds, error: null };
      },
    };
    return b;
  };
  return { getAdminSupabase: () => ({ from: builder }), getSupabase: () => ({}) };
});

import { encryptToken, decryptToken, resolveCredentials } from "../../src/lib/messaging-credentials";
import { sendWhatsAppOTP, sendWithCredentials } from "../../src/lib/whatsapp";

const STORE_B = "00000000-0000-4000-8000-00000000000b";

beforeEach(() => {
  vi.stubEnv("MESSAGING_CREDENTIALS_KEY", randomBytes(32).toString("base64"));
  vi.stubEnv("ULTRAMSG_INSTANCE", "");
  vi.stubEnv("ULTRAMSG_TOKEN", "");
  vi.stubEnv("EVOLUTION_API_URL", "");
  vi.stubEnv("EVOLUTION_API_KEY", "");
  vi.stubEnv("EVOLUTION_PLATFORM_INSTANCE", "");
  db.evoCreds = null;
  db.umCreds = null;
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
    db.umCreds = {
      instance_id: "instB",
      token_ciphertext: `\\x${e.ciphertext.toString("hex")}`,
      token_iv: `\\x${e.iv.toString("hex")}`,
      token_tag: `\\x${e.tag.toString("hex")}`,
    };
    vi.stubEnv("ULTRAMSG_INSTANCE", "platform");
    vi.stubEnv("ULTRAMSG_TOKEN", "platform-token");
    expect(await resolveCredentials(STORE_B)).toEqual({
      provider: "ultramsg",
      instanceId: "instB",
      token: "store-token-9999",
      source: "store",
    });
    expect(db.credFilters).toContainEqual(["store_id", STORE_B]);
  });

  it("prefers connected Evolution over UltraMsg and falls back when disconnected", async () => {
    const evoTok = encryptToken("evo-tok");
    const umTok = encryptToken("um-tok");
    db.evoCreds = {
      instance_id: `store_${STORE_B}`,
      status: "connected",
      token_ciphertext: `\\x${evoTok.ciphertext.toString("hex")}`,
      token_iv: `\\x${evoTok.iv.toString("hex")}`,
      token_tag: `\\x${evoTok.tag.toString("hex")}`,
    };
    db.umCreds = {
      instance_id: "instB",
      token_ciphertext: `\\x${umTok.ciphertext.toString("hex")}`,
      token_iv: `\\x${umTok.iv.toString("hex")}`,
      token_tag: `\\x${umTok.tag.toString("hex")}`,
    };
    vi.stubEnv("EVOLUTION_API_URL", "http://evolution.internal:8080");
    vi.stubEnv("EVOLUTION_API_KEY", "evo-master");
    vi.stubEnv("EVOLUTION_PLATFORM_INSTANCE", "platform_main");

    expect(await resolveCredentials(STORE_B)).toEqual({
      provider: "evolution",
      instanceId: `store_${STORE_B}`,
      token: "evo-tok",
      source: "store",
    });

    db.evoCreds.status = "disconnected";
    expect(await resolveCredentials(STORE_B)).toEqual({
      provider: "ultramsg",
      instanceId: "instB",
      token: "um-tok",
      source: "store",
    });

    db.umCreds = null;
    expect(await resolveCredentials(STORE_B)).toEqual({
      provider: "evolution",
      instanceId: "platform_main",
      token: "evo-master",
      source: "platform",
    });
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
    db.umCreds = {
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

  it("sendWithCredentials dispatches evolution sends with delay 1200 and digits-only number", async () => {
    vi.stubEnv("EVOLUTION_API_URL", "http://evolution.internal:8080");
    vi.stubEnv("EVOLUTION_API_KEY", "evo-master");
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ key: { id: "m1" } }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    const res = await sendWithCredentials(
      { provider: "evolution", instanceId: `store_${STORE_B}`, token: "evo-tok", source: "store" },
      "+994 50 123 45 67",
      "Salam",
    );
    expect(res).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`http://evolution.internal:8080/message/sendText/store_${STORE_B}`);
    expect(new Headers(init.headers).get("apikey")).toBe("evo-master");
    expect(JSON.parse(String(init.body))).toEqual({ number: "994501234567", text: "Salam", delay: 1200 });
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
