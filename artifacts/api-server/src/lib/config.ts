import { resolveSupabaseEnv } from "./env";
import { isProductionRuntime } from "./runtime-env";

/**
 * The one place the API reads process.env (except the Supabase URL/key resolvers in ./env.ts).
 * Getters read lazily, so tests that set env vars after import still see them.
 * Unset and empty values behave exactly as the old inline `process.env.X` reads did.
 */
const env = (): NodeJS.ProcessEnv => process.env;

export const config = {
  get port() { return env()["PORT"]; },
  get isProduction() { return env().NODE_ENV === "production"; },
  get isProductionRuntime() { return isProductionRuntime(env()); },
  /** Outside a real deployment a request without a store host falls back to the first store (dev, E2E). */
  get allowDefaultStore() { return !isProductionRuntime(env()); },
  get logLevel() { return env().LOG_LEVEL; },
  get sentryDsn() { return env().SENTRY_DSN; },
  get sentryEnvironment() { return env().SENTRY_ENVIRONMENT ?? env().NODE_ENV ?? "development"; },
  get sentryRelease() { return env().SENTRY_RELEASE ?? env().RAILWAY_GIT_COMMIT_SHA; },
  get sentryTracesSampleRate() { return Number(env().SENTRY_TRACES_SAMPLE_RATE ?? "0.1"); },
  get posthogApiKey() { return env().POSTHOG_API_KEY?.trim() ?? ""; },
  get posthogHost() { return env().POSTHOG_HOST?.trim() || "https://eu.i.posthog.com"; },
  get allowedOrigins() { return env().ALLOWED_ORIGINS?.split(",").map((s) => s.trim()).filter(Boolean) || []; },
  get platformDomain() { return env().PLATFORM_DOMAIN; },
  get publicApiUrl() { return env().PUBLIC_API_URL; },
  get legacyFirstStoreHosts() { return env().LEGACY_FIRST_STORE_HOSTS ?? ""; },
  get e2eDisableGlobalRateLimit() { return env().E2E_DISABLE_GLOBAL_RATELIMIT === "1"; },
  get e2eDisableAuthRateLimit() { return env().E2E_DISABLE_AUTH_RATELIMIT === "1"; },
  get controlPlaneAnonKey() { return env().CONTROL_PLANE_SUPABASE_ANON_KEY ?? env().CONTROL_PLANE_SUPABASE_SERVICE_KEY ?? ""; },
  get platformQuotaUrl() { return env().PLATFORM_QUOTA_URL; },
  /** Bank details shown on a plan invoice (S15). Empty until the platform owner sets PLAN_BANK_DETAILS. */
  get planBankDetails() { return env().PLAN_BANK_DETAILS?.trim() ?? ""; },
  get platformStatusUrl() { return env().PLATFORM_STATUS_URL ?? ""; },
  get platformSchedulerSecret() { return env().PLATFORM_SCHEDULER_SECRET ?? ""; },
  get platformSecretMaster() { return env().PLATFORM_SECRET_MASTER; },
  get storePlatformSecret() { return env().STORE_PLATFORM_SECRET; },
  get platformControlPlaneUrl() { return env().PLATFORM_CONTROL_PLANE_URL; },
  get multiTenantActivation() { return env().MULTI_TENANT_ACTIVATION === "1"; },
  get bootstrapSecret() { return env().BOOTSTRAP_SECRET; },
  get sessionSecret() { return env().SESSION_SECRET; },
  get devLoginPhones() { return env().DEV_LOGIN_PHONES ?? ""; },
  /** Sign-in codes one store may send in 24 hours (design note password-sign-in.md, case 1). Default 300. */
  get otpStoreDailyCap() {
    const n = Number(env().OTP_STORE_DAILY_CAP);
    return Number.isInteger(n) && n > 0 ? n : 300;
  },
  get trialDays() { return env().TRIAL_DAYS; },
  /** #538 (rbac-v1.md §14.3): role editor flag, `off` | `all` | comma-separated store ids. Unset means off. */
  get rbacRoleEditor() { return env().RBAC_ROLE_EDITOR?.trim() ?? ""; },
  get messagingCredentialsKey() { return env().MESSAGING_CREDENTIALS_KEY; },
  get ultramsgInstance() { return env().ULTRAMSG_INSTANCE ?? ""; },
  get ultramsgToken() { return env().ULTRAMSG_TOKEN ?? ""; },
  get evolutionApiUrl() { return env().EVOLUTION_API_URL?.trim().replace(/\/+$/, "") ?? ""; },
  get evolutionApiKey() { return env().EVOLUTION_API_KEY?.trim() ?? ""; },
  get evolutionPlatformInstance() { return env().EVOLUTION_PLATFORM_INSTANCE?.trim() ?? ""; },
  get evolutionWebhookSecret() { return env().EVOLUTION_WEBHOOK_SECRET?.trim() ?? ""; },
  get evolutionWebhookUrl() { return env().EVOLUTION_WEBHOOK_URL?.trim().replace(/\/+$/, "") ?? ""; },
  get supabaseUrl() { return resolveSupabaseEnv(env()).url.trim().replace(/\/+$/, ""); },
  get r2PublicUrl() { return env().R2_PUBLIC_URL?.trim().replace(/\/+$/, "") ?? ""; },
};
