import { PostHog } from "posthog-node";
import { config } from "./config";

interface PostHogServerLike {
  capture: (payload: { distinctId: string; event: string; properties?: Record<string, unknown> }) => void;
  isFeatureEnabled: (flag: string, distinctId: string) => Promise<boolean | undefined>;
  shutdown: (shutdownTimeoutMs?: number) => Promise<void>;
}

export interface ServerEventInput {
  distinctId: string;
  event: string;
  storeId?: string;
  properties?: Record<string, unknown>;
}

let client: PostHogServerLike | null = null;
let clientKey = "";

function getClient(): PostHogServerLike | null {
  const apiKey = config.posthogApiKey;
  if (!apiKey) return null;
  if (client && clientKey === apiKey) return client;
  clientKey = apiKey;
  client = new PostHog(apiKey, {
    host: config.posthogHost,
    flushAt: 20,
    flushInterval: 10_000,
  });
  return client;
}

/**
 * Fire-and-forget authoritative server-side event capture.
 * A complete no-op when POSTHOG_API_KEY is unset; never throws or blocks a request.
 */
export function captureServerEvent(input: ServerEventInput): void {
  const ph = getClient();
  if (!ph) return;
  try {
    ph.capture({
      distinctId: input.distinctId,
      event: input.event,
      properties: {
        ...(input.storeId ? { store_id: input.storeId } : {}),
        ...input.properties,
      },
    });
  } catch {
    // Analytics must never break an API request.
  }
}

/** Evaluates a PostHog feature flag server-side; returns false when PostHog is disabled or unreachable. */
export async function isServerFeatureEnabled(flag: string, distinctId: string): Promise<boolean> {
  const ph = getClient();
  if (!ph) return false;
  try {
    return (await ph.isFeatureEnabled(flag, distinctId)) === true;
  } catch {
    return false;
  }
}

/** Flushes queued PostHog events before process shutdown or fatal exit. */
export async function flushPostHog(timeoutMs = 2000): Promise<void> {
  if (!client) return;
  const active = client;
  client = null;
  clientKey = "";
  try {
    await active.shutdown(timeoutMs);
  } catch {
    // Ignore shutdown transport errors.
  }
}

/** Test helper: inject a mock client or reset singleton state. */
export function setPostHogServerClientForTests(mock: PostHogServerLike | null, key = "test"): void {
  client = mock;
  clientKey = mock ? key : "";
}
