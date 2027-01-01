import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

const mocks = vi.hoisted(() => ({
  updateState: vi.fn(async () => true),
}));

vi.mock("../../src/lib/messaging-credentials", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/lib/messaging-credentials")>();
  return {
    ...actual,
    updateEvolutionConnectionState: mocks.updateState,
  };
});

import {
  deriveWebhookSecret,
  evolutionWebhookHandler,
  extractPhoneFromJid,
  requireEvolutionWebhookHeader,
  verifyWebhookSecret,
} from "../../src/routes/webhooks/evolution";

const STORE_UUID_A = "00000000-0000-4000-8000-00000000000a";
const STORE_ID_A = `store_${STORE_UUID_A}`;

async function postWebhook(headers: Record<string, string>, body: unknown): Promise<{ status: number; json: unknown }> {
  const app = express();
  app.post("/api/webhooks/evolution", requireEvolutionWebhookHeader, express.json({ limit: "16kb" }), evolutionWebhookHandler);
  let server!: Server;
  await new Promise<void>((r) => { server = app.listen(0, () => r()); });
  const port = (server.address() as AddressInfo).port;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/webhooks/evolution`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
}

describe("evolution webhook", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("EVOLUTION_WEBHOOK_SECRET", "super-secret-value");
    vi.stubEnv("EVOLUTION_PLATFORM_INSTANCE", "platform_main");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("verifies webhook secret in constant time and rejects missing/wrong secrets", () => {
    expect(verifyWebhookSecret("super-secret-value", "super-secret-value")).toBe(true);
    expect(verifyWebhookSecret("wrong", "super-secret-value")).toBe(false);
    expect(verifyWebhookSecret("super-secret-valuX", "super-secret-value")).toBe(false);
    expect(verifyWebhookSecret(undefined, "super-secret-value")).toBe(false);
    expect(verifyWebhookSecret("anything", "")).toBe(false);
  });

  it("extracts E.164 phone numbers only from @s.whatsapp.net user JIDs", () => {
    expect(extractPhoneFromJid("994501234567@s.whatsapp.net")).toBe("+994501234567");
    expect(extractPhoneFromJid("994501234567:12@s.whatsapp.net")).toBe("+994501234567");
    expect(extractPhoneFromJid("12345678901@g.us")).toBeNull();
    expect(extractPhoneFromJid("12345678901@lid")).toBeNull();
    expect(extractPhoneFromJid("invalid")).toBeNull();
    expect(extractPhoneFromJid(null)).toBeNull();
    expect(extractPhoneFromJid(undefined)).toBeNull();
  });

  it("returns 401 when x-webhook-secret is missing or mismatched", async () => {
    const missing = await postWebhook({}, { event: "connection.update", instance: "store_a", data: { state: "open" } });
    expect(missing.status).toBe(401);

    const wrong = await postWebhook(
      { "x-webhook-secret": "bad" },
      { event: "connection.update", instance: "store_a", data: { state: "open" } },
    );
    expect(wrong.status).toBe(401);
    expect(mocks.updateState).not.toHaveBeenCalled();
  });

  it("maps connection.update open -> connected with extracted sender_phone using per-instance HMAC secret", async () => {
    const res = await postWebhook(
      { "x-webhook-secret": deriveWebhookSecret(STORE_ID_A, "super-secret-value") },
      {
        event: "connection.update",
        instance: STORE_ID_A,
        sender: "994501234567@s.whatsapp.net",
        data: { state: "open" },
      },
    );
    expect(res).toEqual({ status: 200, json: { ok: true, updated: true } });
    expect(mocks.updateState).toHaveBeenCalledWith(STORE_UUID_A, STORE_ID_A, {
      status: "connected",
      senderPhone: "+994501234567",
    });
  });

  it("maps close -> disconnected and connecting -> connecting", async () => {
    await postWebhook(
      { "x-webhook-secret": deriveWebhookSecret(STORE_ID_A, "super-secret-value") },
      { event: "CONNECTION_UPDATE", instance: STORE_ID_A, data: { state: "close" } },
    );
    expect(mocks.updateState).toHaveBeenLastCalledWith(STORE_UUID_A, STORE_ID_A, { status: "disconnected", senderPhone: null });

    await postWebhook(
      { "x-webhook-secret": deriveWebhookSecret(STORE_ID_A, "super-secret-value") },
      { event: "connection.update", instance: STORE_ID_A, data: { state: "connecting" } },
    );
    expect(mocks.updateState).toHaveBeenLastCalledWith(STORE_UUID_A, STORE_ID_A, { status: "connecting", senderPhone: null });
  });

  it("accepts null optional fields, ignores non-UUID store names, and tracks platform_main disconnects", async () => {
    const nullFields = await postWebhook(
      { "x-webhook-secret": deriveWebhookSecret(STORE_ID_A, "super-secret-value") },
      { event: "connection.update", instance: STORE_ID_A, sender: null, data: { state: "open", sender: null, wuid: null } },
    );
    expect(nullFields).toEqual({ status: 200, json: { ok: true, updated: true } });
    expect(mocks.updateState).toHaveBeenLastCalledWith(STORE_UUID_A, STORE_ID_A, { status: "connected", senderPhone: null });

    mocks.updateState.mockClear();
    const badUuid = await postWebhook(
      { "x-webhook-secret": "super-secret-value" },
      { event: "connection.update", instance: "store_not_a_uuid", data: { state: "open" } },
    );
    expect(badUuid).toEqual({ status: 200, json: { ok: true, ignored: true } });
    expect(mocks.updateState).not.toHaveBeenCalled();

    const platformInst = await postWebhook(
      { "x-webhook-secret": "super-secret-value" },
      { event: "connection.update", instance: "platform_main", data: { state: "close" } },
    );
    expect(platformInst).toEqual({ status: 200, json: { ok: true, platform: true } });
    expect(mocks.updateState).not.toHaveBeenCalled();
  });

  it("ignores non-connection events and rejects malformed payloads", async () => {
    const ignored = await postWebhook(
      { "x-webhook-secret": "super-secret-value" },
      { event: "messages.upsert", instance: "store_a", data: {} },
    );
    expect(ignored).toEqual({ status: 200, json: { ok: true, ignored: true } });
    expect(mocks.updateState).not.toHaveBeenCalled();

    const invalid = await postWebhook({ "x-webhook-secret": "super-secret-value" }, { nope: true });
    expect(invalid.status).toBe(400);
  });
});
