import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  createOrConnectInstance,
  evolutionConfigured,
  getConnectionState,
  logoutAndDeleteInstance,
  sendEvolutionText,
} from "../../src/lib/evolution-client";

describe("evolution-client", () => {
  beforeEach(() => {
    vi.stubEnv("EVOLUTION_API_URL", "http://evolution.internal:8080/");
    vi.stubEnv("EVOLUTION_API_KEY", "master-key");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reports evolutionConfigured only when both URL and API key are set", () => {
    expect(evolutionConfigured()).toBe(true);
    vi.stubEnv("EVOLUTION_API_KEY", "");
    expect(evolutionConfigured()).toBe(false);
  });

  it("createOrConnectInstance creates an instance, strips data URI prefix, and configures webhook", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          instance: { status: "connecting" },
          hash: "inst-token-123",
          qrcode: { base64: "data:image/png;base64,ABC123==" },
        }),
        { status: 201 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await createOrConnectInstance("store_s1", "https://api.satio.az/api/webhooks/evolution", "sec-1");
    expect(res).toEqual({ qrBase64: "ABC123==", state: "connecting", token: "inst-token-123" });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://evolution.internal:8080/instance/create");
    expect(new Headers(init.headers).get("apikey")).toBe("master-key");
    expect(JSON.parse(String(init.body))).toMatchObject({
      instanceName: "store_s1",
      integration: "WHATSAPP-BAILEYS",
      qrcode: true,
      webhook: {
        enabled: true,
        url: "https://api.satio.az/api/webhooks/evolution",
        headers: { "x-webhook-secret": "sec-1" },
        events: ["CONNECTION_UPDATE"],
      },
    });
  });

  it("createOrConnectInstance syncs webhook and fetches QR when instance already exists (403/409)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: "already exists" }), { status: 403 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ webhook: { enabled: true } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ base64: "QR_FRESH" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const res = await createOrConnectInstance("store_s1", "http://api.railway.internal:8080/api/webhooks/evolution", "sec-2");
    expect(res).toEqual({ qrBase64: "QR_FRESH", state: "connecting", token: "" });
    expect(fetchMock.mock.calls[1]?.[0]).toBe("http://evolution.internal:8080/webhook/set/store_s1");
    expect(fetchMock.mock.calls[2]?.[0]).toBe("http://evolution.internal:8080/instance/connect/store_s1");
  });

  it("getConnectionState returns open, connecting, or close", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ instance: { state: "open" } }), { status: 200 })),
    );
    expect(await getConnectionState("store_s1")).toBe("open");
  });

  it("sendEvolutionText sends digits-only number and delay 1200", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    const res = await sendEvolutionText("store_s1", "+994501234567", "Hello");
    expect(res).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://evolution.internal:8080/message/sendText/store_s1");
    expect(JSON.parse(String(init.body))).toEqual({ number: "994501234567", text: "Hello", delay: 1200 });
  });

  it("logoutAndDeleteInstance treats 404 as idempotent and still deletes if logout fails", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 500 }))
      .mockResolvedValueOnce(new Response("", { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(logoutAndDeleteInstance("store_s1")).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("http://evolution.internal:8080/instance/logout/store_s1");
    expect(fetchMock.mock.calls[1]?.[0]).toBe("http://evolution.internal:8080/instance/delete/store_s1");
  });
});
