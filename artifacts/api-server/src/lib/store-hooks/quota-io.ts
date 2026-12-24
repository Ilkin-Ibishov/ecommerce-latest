/**
 * Store-side quota I/O helpers — fetching effective limits from the Control_Plane
 * and counting live usage from the store's own database.
 *
 * Separated from the pure quota.ts logic to keep I/O testable independently
 * and allow the pure functions to remain side-effect-free.
 *
 * Feature: super-admin-platform
 * Requirements: 15.1, 15.2, 15.6, 15.7
 */
import { getAdminSupabase } from "../supabase";
import { createStoreDb } from "../store-db";
import { logger } from "../logger";
import { storeCredentialFor } from "../platform/store-credential";
import { config } from "../config";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type QuotaLimits = Record<string, number> | null;

// ---------------------------------------------------------------------------
// Effective limits fetch — from Control_Plane via PLATFORM_QUOTA_URL
// ---------------------------------------------------------------------------

/**
 * TTL cache for quota limits fetched from the Control_Plane.
 * Same pattern as platformStatus: short TTL, fail-safe to null (→ 0 limits).
 */
const QUOTA_LIMITS_TTL_MS = 60_000; // 60 seconds

interface LimitsCache {
  limits: QuotaLimits;
  fetchedAt: number;
}

const limitsCaches = new Map<string, LimitsCache>();

/**
 * Read the PLATFORM_QUOTA_URL from env.
 * This is the Control_Plane endpoint that returns quota limits for this store.
 */
function getPlatformQuotaUrl(): string {
  return config.platformQuotaUrl ?? "";
}

/**
 * Read the store's own credential from env (used to authenticate to the CP).
 */
function getStoreSecret(storeId: string): string {
  return storeCredentialFor(storeId);
}

/**
 * Fetch effective quota limits from the Control_Plane.
 *
 * Uses a short TTL cache (~60s). On fetch failure, returns last-known cached value
 * or null (which downstream means all limits are 0 → R15.11).
 *
 * Expected response format from Control_Plane:
 *   { "quota_limits": { "products": 100, "admin_users": 5, "orders_monthly": 500 } }
 */
export async function fetchQuotaLimits(storeId: string): Promise<QuotaLimits> {
  const now = Date.now();
  const limitsCache = limitsCaches.get(storeId) ?? null;

  // Return cached if fresh
  if (limitsCache && now - limitsCache.fetchedAt < QUOTA_LIMITS_TTL_MS) {
    return limitsCache.limits;
  }

  const url = getPlatformQuotaUrl();
  if (!url) {
    // No URL configured — treat as no plan assigned (R15.11)
    return limitsCache?.limits ?? null;
  }

  const secret = getStoreSecret(storeId);
  if (!storeId || !secret) {
    return limitsCache?.limits ?? null;
  }

  try {
    const response = await fetch(url, {
      method: "GET",
      headers: {
        "X-Store-Id": storeId,
        Authorization: `Bearer ${secret}`,
      },
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      logger.warn(
        { statusCode: response.status },
        "quota-limits fetch returned non-OK",
      );
      return limitsCache?.limits ?? null;
    }

    const body = (await response.json()) as { quota_limits?: Record<string, number> };
    const limits = body.quota_limits ?? null;

    // Update cache
    limitsCaches.set(storeId, { limits, fetchedAt: now });
    return limits;
  } catch (err) {
    logger.warn({ err }, "quota-limits fetch failed");
    return limitsCache?.limits ?? null;
  }
}

// ---------------------------------------------------------------------------
// Live usage counting — from the store's own database
// ---------------------------------------------------------------------------

export class QuotaCountError extends Error {
  constructor(resource: string, causeMessage: string) {
    super(`Failed to count ${resource}: ${causeMessage}`);
    this.name = "QuotaCountError";
  }
}

/**
 * Count current live usage of a quota-bounded resource from the store's own DB.
 *
 * Supported resources:
 *  - "products" → the products a plan counts (plan_product_count, rule 07)
 *  - "admin_users" → count of users with role='admin'
 *
 * Throws QuotaCountError on DB failure so quota checks never treat a failed
 * count as 0 usage (API-011).
 */
export async function countLiveUsage(resource: string, storeId: string): Promise<number> {
  const db = createStoreDb(getAdminSupabase(storeId), storeId);

  switch (resource) {
    case "products": {
      // #658 (rule 07): the products a plan counts, as plan_product_count and the limit trigger count them.
      const { data, error } = await db.rpc("plan_product_count", { p_store_id: storeId });
      if (error) {
        logger.warn({ err: error, resource }, "countLiveUsage: failed to count products");
        throw new QuotaCountError(resource, error.message);
      }
      return Number(data ?? 0);
    }

    case "admin_users": {
      const { count, error } = await db
        .from("users")
        .select("*", { count: "exact", head: true })
        .eq("role", "admin");
      if (error) {
        logger.warn({ err: error, resource }, "countLiveUsage: failed to count admin users");
        throw new QuotaCountError(resource, error.message);
      }
      return count ?? 0;
    }

    default:
      // Unknown resource — return 0 (with limit 0, creates will be blocked)
      logger.warn({ resource }, "countLiveUsage: unknown resource");
      return 0;
  }
}

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

/**
 * Reset the quota limits cache (useful in tests).
 */
export function resetQuotaLimitsCache(): void {
  limitsCaches.clear();
}
