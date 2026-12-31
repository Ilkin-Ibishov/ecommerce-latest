import { describe, it, expect, vi, beforeEach } from "vitest";

// #367: the Evolution webhook names only the instance; its store comes from the name, so the update runs
// under that store's header and no other store's row can match.
const mocks = vi.hoisted(() => ({ scopes: [] as unknown[], filters: [] as [string, unknown][] }));
vi.mock("../../src/lib/supabase", () => ({
  getAdminSupabase: (scope: unknown) => {
    mocks.scopes.push(scope);
    const chain: Record<string, unknown> = {
      eq: (col: string, val: unknown) => (mocks.filters.push([col, val]), chain),
      neq: () => chain,
      select: () => chain,
      maybeSingle: async () => ({ data: { store_id: scope }, error: null }),
    };
    return { from: () => ({ update: () => chain }) };
  },
}));

import {
  evolutionInstanceId,
  storeIdOfEvolutionInstance,
  updateEvolutionConnectionState,
} from "../../src/lib/messaging-credentials";

const STORE = "0b5e7c1a-1111-4abc-8def-000000000367";

beforeEach(() => {
  mocks.scopes.length = 0;
  mocks.filters.length = 0;
});

describe("storeIdOfEvolutionInstance", () => {
  it("reads the store back from the instance name", () => {
    expect(storeIdOfEvolutionInstance(evolutionInstanceId(STORE))).toBe(STORE);
  });

  it.each(["platform", "store_", "store_not-a-uuid", `x_${STORE}`, STORE])("returns null for %s", (name) => {
    expect(storeIdOfEvolutionInstance(name)).toBeNull();
  });
});

describe("updateEvolutionConnectionState (#367)", () => {
  it("updates only the named store's row, under that store's client", async () => {
    await expect(updateEvolutionConnectionState(evolutionInstanceId(STORE), { status: "connected" })).resolves.toBe(true);
    expect(mocks.scopes).toEqual([STORE]);
    expect(mocks.filters).toContainEqual(["store_id", STORE]);
  });

  it("touches nothing for a name that is not a store instance", async () => {
    await expect(updateEvolutionConnectionState("platform", { status: "connected" })).resolves.toBe(false);
    expect(mocks.scopes).toEqual([]);
  });
});
