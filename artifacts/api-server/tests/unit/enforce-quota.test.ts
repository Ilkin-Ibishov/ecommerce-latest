import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Request, Response, NextFunction } from 'express';

/**
 * Unit tests for enforceQuota middleware and quota-io helpers.
 *
 * Feature: super-admin-platform
 * Requirements: 15.1, 15.2, 15.3, 15.4, 15.6, 15.7, 15.9, 15.11
 */

// Mock the quota-io module for middleware isolation testing
vi.mock('../../src/lib/store-hooks/quota-io', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/store-hooks/quota-io')>()),
  fetchQuotaLimits: vi.fn(),
  countLiveUsage: vi.fn(),
  resetQuotaLimitsCache: vi.fn(),
}));

// The store's own plan (S15) is checked first; by default it sets no limit, so the control plane decides.
vi.mock('../../src/lib/platform/plan-io', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/plan-io')>()),
  loadPlanState: vi.fn(),
  countPlanUsage: vi.fn(),
  writePlanLimits: vi.fn(async () => undefined),
}));

import { enforceQuota, checkQuota } from '../../src/middlewares/enforceQuota';
import { loadPlanState, countPlanUsage } from '../../src/lib/platform/plan-io';
import { fetchQuotaLimits, countLiveUsage } from '../../src/lib/store-hooks/quota-io';

const mockedFetchQuotaLimits = vi.mocked(fetchQuotaLimits);
const mockedCountLiveUsage = vi.mocked(countLiveUsage);
const mockedLoadPlanState = vi.mocked(loadPlanState);
const mockedCountPlanUsage = vi.mocked(countPlanUsage);
type PlanState = Awaited<ReturnType<typeof loadPlanState>>;
const noPlan = { state: 'none', plan: null, limits: null } as unknown as PlanState;

function mockReq(): Request {
  return { store: { id: "00000000-0000-4000-8000-000000000001", slug: "", status: "active" } } as Request;
}

function mockRes(): Response {
  const res: Partial<Response> = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res as Response;
}

function mockNext(): NextFunction {
  return vi.fn();
}

describe('enforceQuota middleware', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedLoadPlanState.mockResolvedValue(noPlan);
    // The middleware short-circuits (calls next()) when PLATFORM_QUOTA_URL is not set.
    // Set it so quota enforcement is actually exercised.
    process.env.PLATFORM_QUOTA_URL = 'http://mock-control-plane/quota';
  });

  afterEach(() => {
    delete process.env.PLATFORM_QUOTA_URL;
    vi.restoreAllMocks();
  });

  it('calls next() when usage is below limit (R15.3)', async () => {
    mockedFetchQuotaLimits.mockResolvedValue({ products: 100 });
    mockedCountLiveUsage.mockResolvedValue(50);

    const middleware = enforceQuota('products');
    const req = mockReq();
    const res = mockRes();
    const next = mockNext();

    await middleware(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  it('rejects with 403 when usage equals limit (R15.4, R15.9)', async () => {
    mockedFetchQuotaLimits.mockResolvedValue({ products: 50 });
    mockedCountLiveUsage.mockResolvedValue(50);

    const middleware = enforceQuota('products');
    const req = mockReq();
    const res = mockRes();
    const next = mockNext();

    await middleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ error: expect.any(String) }),
    );
  });

  it('rejects with 403 when usage exceeds limit (R15.9)', async () => {
    mockedFetchQuotaLimits.mockResolvedValue({ products: 10 });
    mockedCountLiveUsage.mockResolvedValue(15);

    const middleware = enforceQuota('products');
    const req = mockReq();
    const res = mockRes();
    const next = mockNext();

    await middleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('rejects with 403 when no plan assigned (limits null → 0) (R15.11)', async () => {
    mockedFetchQuotaLimits.mockResolvedValue(null);
    mockedCountLiveUsage.mockResolvedValue(0);

    const middleware = enforceQuota('products');
    const req = mockReq();
    const res = mockRes();
    const next = mockNext();

    await middleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('rejects with 403 when resource is not defined in plan (R15.11)', async () => {
    mockedFetchQuotaLimits.mockResolvedValue({ orders_monthly: 500 });
    mockedCountLiveUsage.mockResolvedValue(0);

    const middleware = enforceQuota('products');
    const req = mockReq();
    const res = mockRes();
    const next = mockNext();

    await middleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('allows the request when usage is 0 and limit is positive', async () => {
    mockedFetchQuotaLimits.mockResolvedValue({ products: 100 });
    mockedCountLiveUsage.mockResolvedValue(0);

    const middleware = enforceQuota('products');
    const req = mockReq();
    const res = mockRes();
    const next = mockNext();

    await middleware(req, res, next);

    expect(next).toHaveBeenCalled();
  });

  it('allows through on unexpected error (fail-open for availability)', async () => {
    mockedFetchQuotaLimits.mockRejectedValue(new Error('network error'));

    const middleware = enforceQuota('products');
    const req = mockReq();
    const res = mockRes();
    const next = mockNext();

    await middleware(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  it('respects the requested parameter for multiple items', async () => {
    mockedFetchQuotaLimits.mockResolvedValue({ products: 10 });
    mockedCountLiveUsage.mockResolvedValue(8);

    // Requesting 3 items: 8 + 3 = 11 > 10 → reject
    const middleware = enforceQuota('products', 3);
    const req = mockReq();
    const res = mockRes();
    const next = mockNext();

    await middleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('allows when requested fits exactly within remaining capacity', async () => {
    mockedFetchQuotaLimits.mockResolvedValue({ products: 10 });
    mockedCountLiveUsage.mockResolvedValue(8);

    // Requesting 2 items: 8 + 2 = 10 <= 10 → allow
    const middleware = enforceQuota('products', 2);
    const req = mockReq();
    const res = mockRes();
    const next = mockNext();

    await middleware(req, res, next);

    expect(next).toHaveBeenCalled();
  });
});

describe('checkQuota with a control plane set (#326)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.PLATFORM_QUOTA_URL = 'http://mock-control-plane/quota';
  });
  afterEach(() => {
    delete process.env.PLATFORM_QUOTA_URL;
  });

  const startPlan = { state: 'paid', plan: 'start', limits: { products: 200, staff: 2 } } as unknown as PlanState;

  it('refuses by the store plan even when the control plane would allow it', async () => {
    mockedLoadPlanState.mockResolvedValue(startPlan);
    mockedCountPlanUsage.mockResolvedValue(200);
    mockedFetchQuotaLimits.mockResolvedValue({ products: 10_000 });
    mockedCountLiveUsage.mockResolvedValue(200);

    const result = await checkQuota('store-1', 'products');
    expect(result).toMatchObject({ allowed: false, httpStatus: 403, reason: 'plan_limit', limit: 200, usage: 200, plan: 'start' });
    expect(mockedFetchQuotaLimits).not.toHaveBeenCalled();
  });

  it('limits staff seats by the store plan', async () => {
    mockedLoadPlanState.mockResolvedValue(startPlan);
    mockedCountPlanUsage.mockResolvedValue(2);

    const result = await checkQuota('store-1', 'staff_seats');
    expect(result).toMatchObject({ allowed: false, reason: 'plan_limit', resource: 'staff_seats', limit: 2 });
  });

  it('still applies the control-plane limit when the store plan allows it', async () => {
    mockedLoadPlanState.mockResolvedValue(startPlan);
    mockedCountPlanUsage.mockResolvedValue(10);
    mockedFetchQuotaLimits.mockResolvedValue({ products: 10 });
    mockedCountLiveUsage.mockResolvedValue(10);

    const result = await checkQuota('store-1', 'products');
    expect(result).toMatchObject({ allowed: false, httpStatus: 403 });
    expect(result).not.toHaveProperty('reason');
  });
});
