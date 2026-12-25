import { config } from "./config";
import { logger } from "./logger";

export type EvolutionConnectionState = "open" | "connecting" | "close";
export interface CreateOrConnectResult { qrBase64: string | null; state: EvolutionConnectionState; token: string }

const REQUEST_TIMEOUT_MS = 10_000;

interface CreateResponse {
  instance?: { status?: string; state?: string; token?: string };
  hash?: string | { apikey?: string };
  qrcode?: { base64?: string };
}
interface ConnectResponse { base64?: string; qrcode?: { base64?: string }; instance?: { state?: string } }
interface StateResponse { instance?: { state?: string }; state?: string }

export const evolutionConfigured = (): boolean => Boolean(config.evolutionApiUrl && config.evolutionApiKey);

function stripBase64Prefix(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/^data:image\/[^;]+;base64,/, "").trim();
  return cleaned.length > 0 ? cleaned : null;
}

const normalizeState = (raw: unknown): EvolutionConnectionState =>
  raw === "open" ? "open" : raw === "connecting" ? "connecting" : "close";

function extractToken(body: CreateResponse): string {
  if (typeof body.hash === "string") return body.hash;
  if (body.hash && typeof body.hash.apikey === "string") return body.hash.apikey;
  return typeof body.instance?.token === "string" ? body.instance.token : "";
}

async function evoFetch(path: string, init: RequestInit = {}, apiKeyOverride?: string): Promise<Response> {
  const baseUrl = config.evolutionApiUrl;
  const apiKey = apiKeyOverride || config.evolutionApiKey;
  if (!baseUrl || !apiKey) throw new Error("Evolution API is not configured");
  const headers = new Headers(init.headers);
  headers.set("apikey", apiKey);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  return fetch(`${baseUrl}${path}`, { ...init, headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
}

async function parseJsonSafe<T>(res: Response): Promise<T | null> {
  try { return (await res.json()) as T; } catch { return null; }
}

function buildWebhookPayload(webhookUrl: string, webhookSecret: string): Record<string, unknown> {
  return {
    enabled: true,
    url: webhookUrl,
    byEvents: false,
    base64: false,
    ...(webhookSecret ? { headers: { "x-webhook-secret": webhookSecret } } : {}),
    events: ["CONNECTION_UPDATE"],
  };
}

async function syncWebhook(instanceName: string, webhookUrl: string, webhookSecret: string): Promise<void> {
  if (!webhookUrl) return;
  const res = await evoFetch(`/webhook/set/${encodeURIComponent(instanceName)}`, {
    method: "POST",
    body: JSON.stringify({ webhook: buildWebhookPayload(webhookUrl, webhookSecret) }),
  });
  if (!res.ok) logger.warn({ instanceName, status: res.status }, "Evolution webhook sync failed");
}

async function connectExisting(
  instanceName: string,
  webhookUrl: string,
  webhookSecret: string,
): Promise<CreateOrConnectResult> {
  await syncWebhook(instanceName, webhookUrl, webhookSecret);
  const res = await evoFetch(`/instance/connect/${encodeURIComponent(instanceName)}`, { method: "GET" });
  if (!res.ok) throw new Error(`Evolution connect failed (${res.status})`);
  const body = (await parseJsonSafe<ConnectResponse>(res)) ?? {};
  const qrBase64 = stripBase64Prefix(body.base64 ?? body.qrcode?.base64);
  if (qrBase64) return { qrBase64, state: "connecting", token: "" };
  return { qrBase64: null, state: await getConnectionState(instanceName), token: "" };
}

/** Creates an Evolution Baileys instance (or syncs webhook and fetches QR if it already exists). */
export async function createOrConnectInstance(
  instanceName: string,
  webhookUrl: string,
  webhookSecret: string,
): Promise<CreateOrConnectResult> {
  const payload: Record<string, unknown> = {
    instanceName,
    integration: "WHATSAPP-BAILEYS",
    qrcode: true,
    ...(webhookUrl ? { webhook: buildWebhookPayload(webhookUrl, webhookSecret) } : {}),
  };
  const res = await evoFetch("/instance/create", { method: "POST", body: JSON.stringify(payload) });
  if (res.status === 403 || res.status === 409) {
    return connectExisting(instanceName, webhookUrl, webhookSecret);
  }
  if (!res.ok) throw new Error(`Evolution create failed (${res.status})`);

  const body = (await parseJsonSafe<CreateResponse>(res)) ?? {};
  const token = extractToken(body);
  let qrBase64 = stripBase64Prefix(body.qrcode?.base64);
  let state = normalizeState(body.instance?.state ?? body.instance?.status);
  if (!qrBase64 && state !== "open") {
    const connected = await connectExisting(instanceName, webhookUrl, webhookSecret);
    qrBase64 = connected.qrBase64;
    state = connected.state;
  }
  return { qrBase64, state, token };
}

/** Reads the current Baileys socket connection state for an Evolution instance. */
export async function getConnectionState(instanceName: string): Promise<EvolutionConnectionState> {
  const res = await evoFetch(`/instance/connectionState/${encodeURIComponent(instanceName)}`, { method: "GET" });
  if (!res.ok) throw new Error(`Evolution connectionState failed (${res.status})`);
  const body = (await parseJsonSafe<StateResponse>(res)) ?? {};
  return normalizeState(body.instance?.state ?? body.state);
}

/** Sends a plain WhatsApp text message with a 1200 ms typing delay to reduce ban risk. */
export async function sendEvolutionText(
  instanceName: string,
  phone: string,
  text: string,
  token?: string,
): Promise<{ ok: boolean; error?: string }> {
  const number = phone.replace(/\D/g, "");
  if (!number) return { ok: false, error: "invalid_phone" };
  try {
    const res = await evoFetch(
      `/message/sendText/${encodeURIComponent(instanceName)}`,
      { method: "POST", body: JSON.stringify({ number, text, delay: 1200 }) },
      config.evolutionApiKey || token,
    );
    if (!res.ok) {
      logger.warn({ instanceName, status: res.status }, "Evolution sendText failed");
      return { ok: false, error: `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    logger.warn({ err, instanceName }, "Evolution sendText error");
    return { ok: false, error: err instanceof Error ? err.message : "Unknown error" };
  }
}

/** Logs out and deletes an Evolution instance; delete still runs if logout fails. */
export async function logoutAndDeleteInstance(instanceName: string): Promise<void> {
  const encoded = encodeURIComponent(instanceName);
  try {
    const logoutRes = await evoFetch(`/instance/logout/${encoded}`, { method: "DELETE" });
    if (!logoutRes.ok && logoutRes.status !== 404 && logoutRes.status !== 400) {
      logger.warn({ instanceName, status: logoutRes.status }, "Evolution logout failed; deleting anyway");
    }
  } catch (err) {
    logger.warn({ err, instanceName }, "Evolution logout threw; deleting anyway");
  }
  const deleteRes = await evoFetch(`/instance/delete/${encoded}`, { method: "DELETE" });
  if (!deleteRes.ok && deleteRes.status !== 404) {
    throw new Error(`Evolution delete failed (${deleteRes.status})`);
  }
}
