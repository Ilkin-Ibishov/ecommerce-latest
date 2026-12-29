import { logger } from "./logger";
import { getAdminSupabase } from "./supabase";
import { assertSessionSecret } from "./session-secret";
import { checkProductionConfig } from "./production-config";

/** Refuses to serve with a missing or unsafe setting. Shared by the Node server and the Worker entry. */
export function assertStartupConfig(): void {
  // SEC-006: getAdminSupabase() throws when SUPABASE_SERVICE_ROLE_KEY is unset, so the API never
  // boots with a degraded anon "admin" client subject to RLS.
  try {
    getAdminSupabase();
  } catch (err) {
    logger.error({ err }, "SUPABASE_SERVICE_ROLE_KEY is required; aborting startup");
    throw err;
  }

  // SEC-010: SESSION_SECRET must be set and at least 32 characters.
  try {
    assertSessionSecret();
  } catch (err) {
    logger.error({ err }, "SESSION_SECRET is required and must be at least 32 characters; aborting startup");
    throw err;
  }

  // S16: a real deployment refuses to start with a dangerous or missing setting and logs each
  // recommended setting that is missing.
  const report = checkProductionConfig(process.env);
  for (const warning of report.warnings) logger.warn({ setting: warning }, "Production setting missing");
  if (report.errors.length > 0) {
    logger.error({ errors: report.errors }, "Production settings are unsafe; aborting startup");
    throw new Error(`Unsafe production settings: ${report.errors.join("; ")}`);
  }
}
