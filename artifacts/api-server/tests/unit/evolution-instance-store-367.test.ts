import { describe, it, expect } from "vitest";
import { evolutionInstanceId, storeIdOfEvolutionInstance } from "../../src/lib/messaging-credentials";

// #367: the Evolution webhook names only the instance; its store comes from the name, so the update runs
// under that store's header and no other store's row can match.
describe("storeIdOfEvolutionInstance", () => {
  const STORE = "0b5e7c1a-1111-4abc-8def-000000000367";

  it("reads the store back from the instance name", () => {
    expect(storeIdOfEvolutionInstance(evolutionInstanceId(STORE))).toBe(STORE);
  });

  it.each(["platform", "store_", "store_not-a-uuid", `x_${STORE}`, STORE])("returns null for %s", (name) => {
    expect(storeIdOfEvolutionInstance(name)).toBeNull();
  });
});
