import { parseConfig, SCHEMA_ENV_KEYS, type AppConfig } from "./config-schema";
import { HOSTING_MARKERS } from "./runtime-env";
import { resolveR2Config, type R2Config } from "./r2-client";
import { cloudflareSaasEnv, type CloudflareSaasEnv } from "./platform/own-domain-cloudflare";

export { parseConfig, type AppConfig } from "./config-schema";

const SUPABASE_ENV_KEYS = [
  "SUPABASE_URL",
  "VITE_SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "VITE_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
] as const;

const WATCHED_KEYS = [...SCHEMA_ENV_KEYS, ...HOSTING_MARKERS, ...SUPABASE_ENV_KEYS] as const;

let cached: { snapshot: Record<string, string | undefined>; value: AppConfig } | null = null;

function takeSnapshot(raw: NodeJS.ProcessEnv): Record<string, string | undefined> {
  const snap: Record<string, string | undefined> = {};
  for (const key of WATCHED_KEYS) snap[key] = raw[key];
  return snap;
}

function isFresh(snap: Record<string, string | undefined>, raw: NodeJS.ProcessEnv): boolean {
  for (const key of WATCHED_KEYS) {
    if (snap[key] !== raw[key]) return false;
  }
  return true;
}

/**
 * Returns the Zod-validated API server config. Automatically re-parses when any
 * watched key on `process.env` mutates (so test stubs remain isolated).
 */
export function getConfig(): AppConfig {
  const raw = process.env;
  if (cached && isFresh(cached.snapshot, raw)) return cached.value;
  const snapshot = takeSnapshot(raw);
  const value = parseConfig(raw);
  cached = { snapshot, value };
  return value;
}

/** Clears the cached config snapshot (useful in tests between env mutations). */
export function resetConfigForTest(): void {
  cached = null;
}

/**
 * The one place the API reads `process.env`. Getters delegate lazily to `getConfig()`
 * so runtime env overrides in tests take effect without module reloads.
 */
export const config: AppConfig & {
  readonly r2: R2Config | null;
  readonly cloudflareSaas: CloudflareSaasEnv | null;
  readonly rawEnv: NodeJS.ProcessEnv;
} = {
  get port() { return getConfig().port; },
  get isProduction() { return getConfig().isProduction; },
  get isProductionRuntime() { return getConfig().isProductionRuntime; },
  get allowDefaultStore() { return getConfig().allowDefaultStore; },
  get logLevel() { return getConfig().logLevel; },
  get sentryDsn() { return getConfig().sentryDsn; },
  get sentryEnvironment() { return getConfig().sentryEnvironment; },
  get sentryRelease() { return getConfig().sentryRelease; },
  get sentryTracesSampleRate() { return getConfig().sentryTracesSampleRate; },
  get posthogApiKey() { return getConfig().posthogApiKey; },
  get posthogHost() { return getConfig().posthogHost; },
  get allowedOrigins() { return getConfig().allowedOrigins; },
  get platformDomain() { return getConfig().platformDomain; },
  get publicApiUrl() { return getConfig().publicApiUrl; },
  get legacyFirstStoreHosts() { return getConfig().legacyFirstStoreHosts; },
  get e2eDisableGlobalRateLimit() { return getConfig().e2eDisableGlobalRateLimit; },
  get e2eDisableAuthRateLimit() { return getConfig().e2eDisableAuthRateLimit; },
  get controlPlaneAnonKey() { return getConfig().controlPlaneAnonKey; },
  get platformQuotaUrl() { return getConfig().platformQuotaUrl; },
  get planBankDetails() { return getConfig().planBankDetails; },
  get platformStatusUrl() { return getConfig().platformStatusUrl; },
  get platformSchedulerSecret() { return getConfig().platformSchedulerSecret; },
  get platformSecretMaster() { return getConfig().platformSecretMaster; },
  get storePlatformSecret() { return getConfig().storePlatformSecret; },
  get platformControlPlaneUrl() { return getConfig().platformControlPlaneUrl; },
  get multiTenantActivation() { return getConfig().multiTenantActivation; },
  get bootstrapSecret() { return getConfig().bootstrapSecret; },
  get sessionSecret() { return getConfig().sessionSecret; },
  get devLoginPhones() { return getConfig().devLoginPhones; },
  get otpStoreDailyCap() { return getConfig().otpStoreDailyCap; },
  get trialDays() { return getConfig().trialDays; },
  get rbacRoleEditor() { return getConfig().rbacRoleEditor; },
  get messagingCredentialsKey() { return getConfig().messagingCredentialsKey; },
  get ultramsgInstance() { return getConfig().ultramsgInstance; },
  get ultramsgToken() { return getConfig().ultramsgToken; },
  get evolutionApiUrl() { return getConfig().evolutionApiUrl; },
  get evolutionApiKey() { return getConfig().evolutionApiKey; },
  get evolutionPlatformInstance() { return getConfig().evolutionPlatformInstance; },
  get evolutionWebhookSecret() { return getConfig().evolutionWebhookSecret; },
  get evolutionWebhookUrl() { return getConfig().evolutionWebhookUrl; },
  get supabase() { return getConfig().supabase; },
  get supabaseUrl() { return getConfig().supabaseUrl; },
  get controlPlane() { return getConfig().controlPlane; },
  get r2PublicUrl() { return getConfig().r2PublicUrl; },
  get r2() { return resolveR2Config(process.env); },
  get cloudflareSaas() { return cloudflareSaasEnv(process.env); },
  get rawEnv() { return process.env; },
};
