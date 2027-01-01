import { isProductionRuntime } from "./runtime-env";
import { resolveSupabaseEnv } from "./env";
import { R2_ENV_KEYS } from "./r2-client";

/**
 * S16 launch gate: settings a real deployment must have, checked once before listen().
 *
 * errors   -> the API refuses to start (a dangerous or broken setting).
 * warnings -> the API starts but logs each one, because the shared test host on Railway runs
 *             as production without a platform domain and must keep working.
 *
 * SUPABASE_SERVICE_ROLE_KEY, SESSION_SECRET and DEV_LOGIN_PHONES already have their own
 * startup checks (supabase.ts, session-secret.ts, otp.ts), so they are not repeated here.
 */
export interface ProductionConfigReport {
  production: boolean;
  errors: string[];
  warnings: string[];
}

const RATE_LIMIT_SWITCHES = ["E2E_DISABLE_GLOBAL_RATELIMIT", "E2E_DISABLE_AUTH_RATELIMIT"] as const;

const RECOMMENDED = [
  ["PLATFORM_DOMAIN", "store subdomains and the store-not-found page need it"],
  ["ALLOWED_ORIGINS", "the platform's own site is refused by CORS without it (store subdomains need only PLATFORM_DOMAIN)"],
  ["MESSAGING_CREDENTIALS_KEY", "owners cannot save their WhatsApp sender without it"],
  ["PLATFORM_SECRET_MASTER", "per-store control-plane credentials cannot be derived without it"],
  ["SENTRY_DSN", "errors in production are not reported anywhere"],
] as const;

export function checkProductionConfig(env: NodeJS.ProcessEnv): ProductionConfigReport {
  const production = isProductionRuntime(env);
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!production) return { production, errors, warnings };

  for (const name of RATE_LIMIT_SWITCHES) {
    if (env[name] === "1") {
      errors.push(`${name} must not be set in production: it turns off the request rate limit`);
    }
  }
  const allowDefault = (env.ALLOW_DEFAULT_STORE ?? "").trim().toLowerCase();
  if (allowDefault === "1" || allowDefault === "true") {
    errors.push("ALLOW_DEFAULT_STORE must not be set in production: requests without a store host must fail closed");
  }
  const supabase = resolveSupabaseEnv(env);
  // resolveSupabaseEnv prefers VITE_SUPABASE_URL; a stale copy from the test host would point at the wrong project.
  const viteUrl = (env.VITE_SUPABASE_URL ?? "").trim();
  const plainUrl = (env.SUPABASE_URL ?? "").trim();
  if (viteUrl && plainUrl && viteUrl !== plainUrl) {
    errors.push("VITE_SUPABASE_URL and SUPABASE_URL differ; the API would use VITE_SUPABASE_URL");
  }
  const viteKey = (env.VITE_SUPABASE_ANON_KEY ?? "").trim();
  const plainKey = (env.SUPABASE_ANON_KEY ?? "").trim();
  if (viteKey && plainKey && viteKey !== plainKey) {
    errors.push("VITE_SUPABASE_ANON_KEY and SUPABASE_ANON_KEY differ; the API would use VITE_SUPABASE_ANON_KEY");
  }
  if (!supabase.url) errors.push("SUPABASE_URL is required in production");
  if (!supabase.anonKey) errors.push("SUPABASE_ANON_KEY is required in production");
  if (supabase.url && !supabase.url.startsWith("https://")) {
    errors.push("SUPABASE_URL must use https:// in production");
  }

  for (const [name, why] of RECOMMENDED) {
    if ((env[name] ?? "").trim() === "") warnings.push(`${name} is not set: ${why}`);
  }

  const evoUrl = (env.EVOLUTION_API_URL ?? "").trim();
  const evoKey = (env.EVOLUTION_API_KEY ?? "").trim();
  const evoInstance = (env.EVOLUTION_PLATFORM_INSTANCE ?? "").trim();
  const evoWebhook = (env.EVOLUTION_WEBHOOK_SECRET ?? "").trim();
  const evoWebhookUrl = (env.EVOLUTION_WEBHOOK_URL ?? "").trim();
  const publicApiUrl = (env.PUBLIC_API_URL ?? "").trim();
  const hasAnyEvolution = Boolean(evoUrl || evoKey || evoInstance);
  const hasEvolution = Boolean(evoUrl && evoKey && evoInstance);
  const hasUltramsg = Boolean((env.ULTRAMSG_INSTANCE ?? "").trim() && (env.ULTRAMSG_TOKEN ?? "").trim());
  if (hasAnyEvolution && !hasEvolution) {
    const missingEvo = [
      !evoUrl && "EVOLUTION_API_URL",
      !evoKey && "EVOLUTION_API_KEY",
      !evoInstance && "EVOLUTION_PLATFORM_INSTANCE",
    ].filter(Boolean).join(", ");
    warnings.push(`Incomplete Evolution configuration; missing: ${missingEvo}`);
  } else if (!hasEvolution && !hasUltramsg) {
    warnings.push("EVOLUTION_API_URL is not set: sign-in codes cannot be sent without the platform WhatsApp sender");
  }
  if (evoUrl) {
    if (!evoWebhook) {
      warnings.push("EVOLUTION_WEBHOOK_SECRET is not set: Evolution connection webhooks cannot be verified");
    }
    if (!evoWebhookUrl && !publicApiUrl) {
      warnings.push("EVOLUTION_WEBHOOK_URL is not set: set it (or PUBLIC_API_URL) for Evolution webhooks");
    }
    if (!evoUrl.startsWith("https://") && !evoUrl.includes(".railway.internal")) {
      warnings.push("EVOLUTION_API_URL should use https:// outside Railway private networking");
    }
  }

  const r2Set = R2_ENV_KEYS.filter((k) => (env[k] ?? "").trim() !== "");
  if (r2Set.length > 0 && r2Set.length < R2_ENV_KEYS.length) {
    const missing = R2_ENV_KEYS.filter((k) => (env[k] ?? "").trim() === "");
    errors.push(`Incomplete R2 configuration; missing: ${missing.join(", ")}`);
  } else if (r2Set.length === 0) {
    warnings.push("R2_ACCOUNT_ID is not set: media uploads fall back to Supabase Storage");
  } else {
    const r2PublicUrl = (env.R2_PUBLIC_URL ?? "").trim();
    if (!r2PublicUrl.startsWith("https://")) {
      errors.push("R2_PUBLIC_URL must use https:// in production");
    }
  }
  return { production, errors, warnings };
}
