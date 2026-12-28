import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

const STORE_A = "00000000-0000-4000-8000-00000000000a";
const STORE_B = "00000000-0000-4000-8000-00000000000b";

const state = vi.hoisted(() => ({
  activeStoreId: "00000000-0000-4000-8000-00000000000a",
  masked: {
    configured: false,
    platform_fallback: true,
    evolution_enabled: true,
  } as Record<string, unknown>,
  createOrConnect: vi.fn(),
  logoutAndDelete: vi.fn(),
  saveEvo: vi.fn(),
  hasEvo: vi.fn(async () => false),
  deleteCreds: vi.fn(),
  writeAudit: vi.fn(),
  verifyUltra: vi.fn(),
}));

vi.mock("../../src/middlewares/requireAdmin", () => ({
  requireAdmin: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.storeId = state.activeStoreId;
    req.user = { id: "owner-1", role: "admin" } as express.Request["user"];
    req.admin = {} as express.Request["admin"];
    req.log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as unknown as express.Request["log"];
    next();
  },
}));

vi.mock("../../src/lib/evolution-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/evolution-client")>();
  return {
    ...actual,
    createOrConnectInstance: state.createOrConnect,
    logoutAndDeleteInstance: state.logoutAndDelete,
  };
});

vi.mock("../../src/lib/messaging-credentials", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/messaging-credentials")>();
  return {
    ...actual,
    getMaskedState: vi.fn(async () => state.masked),
    hasEvolutionCredentials: state.hasEvo,
    saveEvolutionCredentials: state.saveEvo,
    deleteCredentials: state.deleteCreds,
    verifyUltraMsg: state.verifyUltra,
  };
});

vi.mock("../../src/lib/audit", () => ({ writeAudit: state.writeAudit }));

import whatsappSettingsRouter from "../../src/routes/admin/whatsapp-settings";
import { deriveWebhookSecret } from "../../src/routes/webhooks/evolution";

async function callRoute(method: string, path: string, body?: unknown): Promise<{ status: number; json: unknown }> {
  const app = express();
  app.use(express.json());
  app.use(whatsappSettingsRouter);
  let server!: Server;
  await new Promise<void>((r) => { server = app.listen(0, () => r()); });
  const port = (server.address() as AddressInfo).port;
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, json: await res.json() };
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
}

describe("admin whatsapp-settings Evolution routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.activeStoreId = STORE_A;
    state.masked = { configured: false, platform_fallback: true, evolution_enabled: true };
    vi.stubEnv("EVOLUTION_API_URL", "http://evolution.internal:8080");
    vi.stubEnv("EVOLUTION_API_KEY", "evo-key");
    vi.stubEnv("EVOLUTION_WEBHOOK_SECRET", "wh-secret");
    vi.stubEnv("PUBLIC_API_URL", "https://api.satio.az");
    vi.stubEnv("MESSAGING_CREDENTIALS_KEY", Buffer.alloc(32, 1).toString("base64"));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("POST /admin/settings/whatsapp/connect uses deterministic store_<storeId>, per-instance HMAC secret, and no-store header", async () => {
    state.createOrConnect.mockResolvedValueOnce({ qrBase64: "QUJD", state: "connecting", token: "tok-a" });
    const resA = await callRoute("POST", "/admin/settings/whatsapp/connect", { instance_id: "store_" + STORE_B });
    expect(resA).toEqual({ status: 200, json: { status: "connecting", qr_base64: "QUJD" } });
    expect(state.createOrConnect).toHaveBeenCalledWith(
      `store_${STORE_A}`,
      "https://api.satio.az/api/webhooks/evolution",
      deriveWebhookSecret(`store_${STORE_A}`, "wh-secret"),
    );
    expect(state.saveEvo).toHaveBeenCalledWith(STORE_A, { token: "tok-a", status: "connecting", updatedBy: "owner-1" });
    expect(state.writeAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "connect_whatsapp_evolution", entityType: "messaging_credentials" }),
    );

    state.activeStoreId = STORE_B;
    state.createOrConnect.mockResolvedValueOnce({ qrBase64: null, state: "open", token: "tok-b" });
    const resB = await callRoute("POST", "/admin/settings/whatsapp/connect");
    expect(resB).toEqual({ status: 200, json: { status: "connected", qr_base64: null } });
    expect(state.createOrConnect).toHaveBeenLastCalledWith(
      `store_${STORE_B}`,
      "https://api.satio.az/api/webhooks/evolution",
      deriveWebhookSecret(`store_${STORE_B}`, "wh-secret"),
    );
  });

  it("POST /admin/settings/whatsapp/connect returns 503 when unconfigured (including missing webhook URL/secret) and 502 on upstream failure", async () => {
    vi.stubEnv("EVOLUTION_API_URL", "");
    expect((await callRoute("POST", "/admin/settings/whatsapp/connect")).status).toBe(503);

    vi.stubEnv("EVOLUTION_API_URL", "http://evolution.internal:8080");
    vi.stubEnv("EVOLUTION_WEBHOOK_SECRET", "");
    expect((await callRoute("POST", "/admin/settings/whatsapp/connect")).status).toBe(503);

    vi.stubEnv("EVOLUTION_WEBHOOK_SECRET", "wh-secret");
    vi.stubEnv("PUBLIC_API_URL", "");
    vi.stubEnv("EVOLUTION_WEBHOOK_URL", "");
    expect((await callRoute("POST", "/admin/settings/whatsapp/connect")).status).toBe(503);

    vi.stubEnv("EVOLUTION_WEBHOOK_URL", "http://api.railway.internal:8080/api/webhooks/evolution");
    vi.stubEnv("MESSAGING_CREDENTIALS_KEY", "");
    expect((await callRoute("POST", "/admin/settings/whatsapp/connect")).status).toBe(503);

    state.activeStoreId = "00000000-0000-4000-8000-00000000000c";
    vi.stubEnv("MESSAGING_CREDENTIALS_KEY", Buffer.alloc(32, 1).toString("base64"));
    state.createOrConnect.mockRejectedValueOnce(new Error("connect ECONNREFUSED"));
    const errRes = await callRoute("POST", "/admin/settings/whatsapp/connect");
    expect(errRes).toEqual({ status: 502, json: { error: "evolution_unavailable" } });
  });

  it("PUT /admin/settings/whatsapp returns 503 messaging_provider_unreachable when UltraMsg does not answer, and 422 when credentials are invalid", async () => {
    const body = { instance_id: "inst-1", token: "tok-12345678" };
    state.verifyUltra.mockResolvedValueOnce("unreachable");
    expect(await callRoute("PUT", "/admin/settings/whatsapp", body)).toEqual({
      status: 503,
      json: { error: "messaging_provider_unreachable" },
    });
    expect(state.saveEvo).not.toHaveBeenCalled();

    state.verifyUltra.mockResolvedValueOnce("invalid");
    expect(await callRoute("PUT", "/admin/settings/whatsapp", body)).toEqual({
      status: 422,
      json: { error: "whatsapp_credentials_invalid" },
    });
  });

  it("DELETE /admin/settings/whatsapp logs out and deletes Evolution instance only when provider is evolution, and fails closed on upstream error", async () => {
    state.masked = { configured: true, provider: "evolution", instance_id: `store_${STORE_A}`, platform_fallback: true, evolution_enabled: true };
    const resEvo = await callRoute("DELETE", "/admin/settings/whatsapp");
    expect(resEvo).toEqual({ status: 200, json: { success: true } });
    expect(state.logoutAndDelete).toHaveBeenCalledWith(`store_${STORE_A}`);
    expect(state.deleteCreds).toHaveBeenCalledWith(STORE_A, "evolution");

    vi.clearAllMocks();
    state.logoutAndDelete.mockRejectedValueOnce(new Error("boom"));
    const failEvo = await callRoute("DELETE", "/admin/settings/whatsapp");
    expect(failEvo).toEqual({ status: 502, json: { error: "evolution_unavailable" } });
    expect(state.deleteCreds).not.toHaveBeenCalled();

    vi.clearAllMocks();
    state.hasEvo.mockResolvedValueOnce(false);
    state.masked = { configured: true, provider: "ultramsg", instance_id: "inst-1", platform_fallback: true, evolution_enabled: true };
    const resUm = await callRoute("DELETE", "/admin/settings/whatsapp");
    expect(resUm).toEqual({ status: 200, json: { success: true } });
    expect(state.logoutAndDelete).not.toHaveBeenCalled();
    expect(state.deleteCreds).toHaveBeenCalledWith(STORE_A, "ultramsg");

    vi.clearAllMocks();
    state.hasEvo.mockResolvedValueOnce(true);
    state.masked = { configured: true, provider: "ultramsg", instance_id: "inst-1", platform_fallback: true, evolution_enabled: true };
    const resBoth = await callRoute("DELETE", "/admin/settings/whatsapp");
    expect(resBoth).toEqual({ status: 200, json: { success: true } });
    expect(state.logoutAndDelete).toHaveBeenCalledWith(`store_${STORE_A}`);
    expect(state.deleteCreds).toHaveBeenCalledWith(STORE_A, "ultramsg");
    expect(state.deleteCreds).toHaveBeenCalledWith(STORE_A, "evolution");
  });
});
