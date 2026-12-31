// One place that decides "is this a real deployment?". NODE_ENV alone is not enough: a host that
// forgets to set it (Railway defaults to unset) would otherwise count as development and accept
// the hard-coded OTP bypass. Any hosting marker below also counts as production.
export const HOSTING_MARKERS = [
  "RAILWAY_ENVIRONMENT",
  "RAILWAY_ENVIRONMENT_NAME",
  "RAILWAY_PROJECT_ID",
  "RAILWAY_SERVICE_ID",
  "RAILWAY_PUBLIC_DOMAIN",
  "RENDER",
  "RENDER_SERVICE_ID",
  "VERCEL",
  "VERCEL_ENV",
] as const;

export function isProductionRuntime(env: Record<string, string | undefined>): boolean {
  if (env.NODE_ENV === "production") return true;
  return HOSTING_MARKERS.some((k) => (env[k] ?? "").trim() !== "");
}
