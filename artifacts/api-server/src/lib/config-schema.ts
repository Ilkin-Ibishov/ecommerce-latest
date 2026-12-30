import { z } from "zod";
import { resolveControlPlaneEnv, resolveSupabaseEnv } from "./env";
import { isProductionRuntime } from "./runtime-env";

const optStr = z.string().optional();
const flagOne = optStr.transform((v) => v === "1");
const trimmedStr = optStr.transform((v) => v?.trim() ?? "");
const trimmedUrl = optStr.transform((v) => v?.trim().replace(/\/+$/, "") ?? "");

const AllowDefaultStoreSchema = optStr
  .transform((v) => (v ?? "").trim().toLowerCase())
  .refine((v) => v === "" || v === "0" || v === "1" || v === "false" || v === "true", {
    message: "ALLOW_DEFAULT_STORE must be 1, 0, true, or false",
  })
  .transform((v) => v === "1" || v === "true");

const SampleRateSchema = optStr
  .transform((v) => (v === undefined || v.trim() === "" ? 0.1 : Number(v)))
  .refine((n) => Number.isFinite(n) && n >= 0 && n <= 1, {
    message: "SENTRY_TRACES_SAMPLE_RATE must be a number between 0 and 1",
  });

const PositiveIntDefault300Schema = optStr
  .transform((v) => (v === undefined || v.trim() === "" ? 300 : Number(v)))
  .refine((n) => Number.isInteger(n) && n > 0, {
    message: "OTP_STORE_DAILY_CAP must be a positive integer",
  });

export const EnvSchema = z.object({
  PORT: optStr,
  NODE_ENV: optStr,
  ALLOW_DEFAULT_STORE: AllowDefaultStoreSchema,
  LOG_LEVEL: optStr,
  SENTRY_DSN: optStr,
  SENTRY_ENVIRONMENT: optStr,
  SENTRY_RELEASE: optStr,
  RAILWAY_GIT_COMMIT_SHA: optStr,
  SENTRY_TRACES_SAMPLE_RATE: SampleRateSchema,
  POSTHOG_API_KEY: trimmedStr,
  POSTHOG_HOST: optStr.transform((v) => v?.trim() || "https://eu.i.posthog.com"),
  ALLOWED_ORIGINS: optStr.transform((v) =>
    v?.split(",").map((s) => s.trim()).filter(Boolean) ?? [],
  ),
  PLATFORM_DOMAIN: optStr,
  PUBLIC_API_URL: optStr,
  LEGACY_FIRST_STORE_HOSTS: optStr.transform((v) => v ?? ""),
  E2E_DISABLE_GLOBAL_RATELIMIT: flagOne,
  E2E_DISABLE_AUTH_RATELIMIT: flagOne,
  CONTROL_PLANE_SUPABASE_ANON_KEY: optStr,
  CONTROL_PLANE_SUPABASE_SERVICE_KEY: optStr,
  CONTROL_PLANE_SUPABASE_URL: optStr,
  PLATFORM_QUOTA_URL: optStr,
  PLAN_BANK_DETAILS: trimmedStr,
  PLATFORM_STATUS_URL: optStr.transform((v) => v ?? ""),
  PLATFORM_SCHEDULER_SECRET: optStr.transform((v) => v ?? ""),
  PLATFORM_SECRET_MASTER: optStr,
  STORE_PLATFORM_SECRET: optStr,
  PLATFORM_CONTROL_PLANE_URL: optStr,
  MULTI_TENANT_ACTIVATION: flagOne,
  BOOTSTRAP_SECRET: optStr,
  SESSION_SECRET: optStr,
  DEV_LOGIN_PHONES: optStr.transform((v) => v ?? ""),
  OTP_STORE_DAILY_CAP: PositiveIntDefault300Schema,
  TRIAL_DAYS: optStr,
  RBAC_ROLE_EDITOR: trimmedStr,
  MESSAGING_CREDENTIALS_KEY: optStr,
  ULTRAMSG_INSTANCE: optStr.transform((v) => v ?? ""),
  ULTRAMSG_TOKEN: optStr.transform((v) => v ?? ""),
  EVOLUTION_API_URL: trimmedUrl,
  EVOLUTION_API_KEY: trimmedStr,
  EVOLUTION_PLATFORM_INSTANCE: trimmedStr,
  EVOLUTION_WEBHOOK_SECRET: trimmedStr,
  EVOLUTION_WEBHOOK_URL: trimmedUrl,
  R2_PUBLIC_URL: trimmedUrl,
});

export const SCHEMA_ENV_KEYS = Object.keys(EnvSchema.shape) as readonly string[];

export interface AppConfig {
  readonly port: string | undefined;
  readonly isProduction: boolean;
  readonly isProductionRuntime: boolean;
  readonly allowDefaultStore: boolean;
  readonly logLevel: string | undefined;
  readonly sentryDsn: string | undefined;
  readonly sentryEnvironment: string;
  readonly sentryRelease: string | undefined;
  readonly sentryTracesSampleRate: number;
  readonly posthogApiKey: string;
  readonly posthogHost: string;
  readonly allowedOrigins: readonly string[];
  readonly platformDomain: string | undefined;
  readonly publicApiUrl: string | undefined;
  readonly legacyFirstStoreHosts: string;
  readonly e2eDisableGlobalRateLimit: boolean;
  readonly e2eDisableAuthRateLimit: boolean;
  readonly controlPlaneAnonKey: string;
  readonly platformQuotaUrl: string | undefined;
  readonly planBankDetails: string;
  readonly platformStatusUrl: string;
  readonly platformSchedulerSecret: string;
  readonly platformSecretMaster: string | undefined;
  readonly storePlatformSecret: string | undefined;
  readonly platformControlPlaneUrl: string | undefined;
  readonly multiTenantActivation: boolean;
  readonly bootstrapSecret: string | undefined;
  readonly sessionSecret: string | undefined;
  readonly devLoginPhones: string;
  readonly otpStoreDailyCap: number;
  readonly trialDays: string | undefined;
  readonly rbacRoleEditor: string;
  readonly messagingCredentialsKey: string | undefined;
  readonly ultramsgInstance: string;
  readonly ultramsgToken: string;
  readonly evolutionApiUrl: string;
  readonly evolutionApiKey: string;
  readonly evolutionPlatformInstance: string;
  readonly evolutionWebhookSecret: string;
  readonly evolutionWebhookUrl: string;
  readonly supabase: { url: string; anonKey: string; serviceKey: string };
  readonly supabaseUrl: string;
  readonly controlPlane: { url: string; serviceKey: string };
  readonly r2PublicUrl: string;
}

/** Parse and validate an environment map against the API server Zod schema. */
export function parseConfig(raw: Record<string, string | undefined>): AppConfig {
  const e = EnvSchema.parse(raw);
  const productionRuntime = isProductionRuntime(raw);
  const supabase = resolveSupabaseEnv(raw);
  return {
    port: e.PORT,
    isProduction: e.NODE_ENV === "production",
    isProductionRuntime: productionRuntime,
    // S7: explicit opt-in outside production only; always fails closed in production.
    allowDefaultStore: !productionRuntime && e.ALLOW_DEFAULT_STORE,
    logLevel: e.LOG_LEVEL,
    sentryDsn: e.SENTRY_DSN,
    sentryEnvironment: e.SENTRY_ENVIRONMENT ?? e.NODE_ENV ?? "development",
    sentryRelease: e.SENTRY_RELEASE ?? e.RAILWAY_GIT_COMMIT_SHA,
    sentryTracesSampleRate: e.SENTRY_TRACES_SAMPLE_RATE,
    posthogApiKey: e.POSTHOG_API_KEY,
    posthogHost: e.POSTHOG_HOST,
    allowedOrigins: e.ALLOWED_ORIGINS,
    platformDomain: e.PLATFORM_DOMAIN,
    publicApiUrl: e.PUBLIC_API_URL,
    legacyFirstStoreHosts: e.LEGACY_FIRST_STORE_HOSTS,
    e2eDisableGlobalRateLimit: e.E2E_DISABLE_GLOBAL_RATELIMIT,
    e2eDisableAuthRateLimit: e.E2E_DISABLE_AUTH_RATELIMIT,
    controlPlaneAnonKey: e.CONTROL_PLANE_SUPABASE_ANON_KEY ?? e.CONTROL_PLANE_SUPABASE_SERVICE_KEY ?? "",
    platformQuotaUrl: e.PLATFORM_QUOTA_URL,
    planBankDetails: e.PLAN_BANK_DETAILS,
    platformStatusUrl: e.PLATFORM_STATUS_URL,
    platformSchedulerSecret: e.PLATFORM_SCHEDULER_SECRET,
    platformSecretMaster: e.PLATFORM_SECRET_MASTER,
    storePlatformSecret: e.STORE_PLATFORM_SECRET,
    platformControlPlaneUrl: e.PLATFORM_CONTROL_PLANE_URL,
    multiTenantActivation: e.MULTI_TENANT_ACTIVATION,
    bootstrapSecret: e.BOOTSTRAP_SECRET,
    sessionSecret: e.SESSION_SECRET,
    devLoginPhones: e.DEV_LOGIN_PHONES,
    otpStoreDailyCap: e.OTP_STORE_DAILY_CAP,
    trialDays: e.TRIAL_DAYS,
    rbacRoleEditor: e.RBAC_ROLE_EDITOR,
    messagingCredentialsKey: e.MESSAGING_CREDENTIALS_KEY,
    ultramsgInstance: e.ULTRAMSG_INSTANCE,
    ultramsgToken: e.ULTRAMSG_TOKEN,
    evolutionApiUrl: e.EVOLUTION_API_URL,
    evolutionApiKey: e.EVOLUTION_API_KEY,
    evolutionPlatformInstance: e.EVOLUTION_PLATFORM_INSTANCE,
    evolutionWebhookSecret: e.EVOLUTION_WEBHOOK_SECRET,
    evolutionWebhookUrl: e.EVOLUTION_WEBHOOK_URL,
    supabase,
    supabaseUrl: supabase.url.trim().replace(/\/+$/, ""),
    controlPlane: resolveControlPlaneEnv(raw),
    r2PublicUrl: e.R2_PUBLIC_URL,
  };
}
