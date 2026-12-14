/**
 * enforceQuota middleware factory — guards quota-bounded create routes.
 *
 * Checks current usage vs limit using claimQuota() from lib/store-hooks/quota.ts,
 * rejects with 403 on exceeded. Fetches effective limits from the Control_Plane
 * via env-configured PLATFORM_QUOTA_URL, counts live data from the store's own DB.
 *
 * Usage:
 *   router.post("/admin/products", requireAdmin, enforceQuota("products"), ...handler);
 *
 * Feature: super-admin-platform
 * Requirements: 15.1, 15.2, 15.3, 15.4, 15.9, 15.11, 15.12
 */
import type { Request, Response, NextFunction } from "express";
import { claimQuota, getEffectiveLimit } from "../lib/store-hooks/quota";
import { fetchQuotaLimits, countLiveUsage, QuotaCountError } from "../lib/store-hooks/quota-io";
import { storeIdOf } from "../lib/store-scope";
import { logger } from "../lib/logger";
import { config } from "../lib/config";
import { loadPlanState, countPlanUsage, writePlanLimits, PlanReadError, type UsageResource } from "../lib/platform/plan-io";

export type QuotaCheckResult =
  | { allowed: true }
  | {
      allowed: false;
      httpStatus: 403 | 503;
      error: string;
      /** Set when the store's own plan (S15) refused it: the admin offers the next plan. */
      reason?: "plan_limit";
      resource?: string;
      limit?: number;
      usage?: number;
      plan?: string | null;
    };

const LOCAL_RESOURCES: Record<string, UsageResource> = { products: "products", staff_seats: "staff_seats" };

/**
 * The store's own plan limits (bible §7, design note s15-plans-and-trial §4), checked before any control-plane limit.
 * A store with no plan history has no limits. Fails closed (503) when the plan or the count cannot be read.
 */
async function checkLocalPlanLimit(storeId: string, resource: string, requested: number): Promise<QuotaCheckResult> {
  const local = LOCAL_RESOURCES[resource];
  if (!local) return { allowed: true };
  try {
    const state = await loadPlanState(storeId);
    // The database re-checks against these numbers under a lock, so two creates at once cannot both pass (#325).
    await writePlanLimits(storeId, state.limits ? { products: state.limits.products, staff: state.limits.staff } : null);
    const limit = local === "products" ? state.limits?.products : state.limits?.staff;
    if (limit === null || limit === undefined) return { allowed: true };
    const usage = await countPlanUsage(storeId, local);
    if (usage + Math.max(1, Math.floor(requested)) <= limit) return { allowed: true };
    return { allowed: false, httpStatus: 403, error: "Plan limit reached", reason: "plan_limit", resource, limit, usage, plan: state.plan };
  } catch (err) {
    if (err instanceof PlanReadError) {
      logger.error({ err, resource }, "checkQuota: plan read failed, failing closed");
      return { allowed: false, httpStatus: 503, error: "Quota check unavailable" };
    }
    throw err;
  }
}

/**
 * Evaluate plan quota for a resource.
 *
 * - Always applies the store's own plan from the shared database (S15); when PLATFORM_QUOTA_URL is set, the
 *   control plane's limit must pass too.
 * - Fails CLOSED (503) if counting the store's own DB usage fails (QuotaCountError),
 *   preventing DB errors from masquerading as 0 usage (API-011).
 * - Fails OPEN on unexpected Control_Plane fetch errors to preserve store availability.
 */
export async function checkQuota(storeId: string, resource: string, requested = 1): Promise<QuotaCheckResult> {
  try {
    // The store's own plan (S15) applies whether or not a control plane is set up (#326).
    const local = await checkLocalPlanLimit(storeId, resource, requested);
    if (!local.allowed) return local;

    const quotaUrl = config.platformQuotaUrl;
    // The control plane has no staff-seat quota; staff seats are an S15 local plan limit only.
    if (!quotaUrl || resource === "staff_seats") return local;

    const limits = await fetchQuotaLimits(storeId);
    const limit = getEffectiveLimit(limits, resource);
    const currentUsage = await countLiveUsage(resource, storeId);
    const result = claimQuota({ currentUsage, limit, requested });

    if (result.allowed) {
      return { allowed: true };
    }
    return { allowed: false, httpStatus: result.httpStatus, error: result.error };
  } catch (err) {
    if (err instanceof QuotaCountError) {
      logger.error({ err, resource }, "checkQuota: DB usage count failed, failing closed");
      return { allowed: false, httpStatus: 503, error: "Quota check unavailable" };
    }
    logger.warn({ err, resource }, "enforceQuota: unexpected error, allowing request through");
    return { allowed: true };
  }
}

/**
 * Factory: returns an Express middleware that enforces plan-based quota for the
 * given resource name.
 *
 * @param resource - The quota-bounded resource name (e.g. "products", "admin_users")
 * @param requested - Number of items being created (defaults to 1)
 */
export function enforceQuota(resource: string, requested = 1) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const result = await checkQuota(storeIdOf(req), resource, requested);
    if (result.allowed) {
      next();
      return;
    }
    const { error, reason, resource: limited, limit, usage, plan } = result;
    res.status(result.httpStatus).json({ error, reason, resource: limited, limit, usage, plan });
  };
}
