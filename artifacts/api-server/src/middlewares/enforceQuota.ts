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

export type QuotaCheckResult =
  | { allowed: true }
  | { allowed: false; httpStatus: 403 | 503; error: string };

/**
 * Evaluate plan quota for a resource.
 *
 * - Skips enforcement when PLATFORM_QUOTA_URL is unset.
 * - Fails CLOSED (503) if counting the store's own DB usage fails (QuotaCountError),
 *   preventing DB errors from masquerading as 0 usage (API-011).
 * - Fails OPEN on unexpected Control_Plane fetch errors to preserve store availability.
 */
export async function checkQuota(storeId: string, resource: string, requested = 1): Promise<QuotaCheckResult> {
  try {
    const quotaUrl = config.platformQuotaUrl;
    if (!quotaUrl) {
      return { allowed: true };
    }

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
    res.status(result.httpStatus).json({ error: result.error });
  };
}
