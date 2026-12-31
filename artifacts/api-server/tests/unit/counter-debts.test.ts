import { describe, expect, it, vi } from "vitest";
import type { StoreDb } from "../../src/lib/store-db";
import { DebtCapMissingError, loadOpenDebts } from "../../src/lib/counter-debts";

const STORE = "00000000-0000-4000-8000-000000000001";
const debtor = (balance: number, owed_since: string) => ({ customer_id: owed_since, balance, owed_since });

function fakeDb(settings: unknown, debts: unknown[] = []): StoreDb {
  const rpc = vi.fn((fn: string) => Promise.resolve(
    fn === "counter_settings_effective" ? { data: settings, error: null } : { data: debts, error: null },
  ));
  return { storeId: STORE, rpc } as unknown as StoreDb;
}

describe("loadOpenDebts (#891)", () => {
  it("lists who owes, oldest first, with the store's own cap", async () => {
    const db = fakeDb({ debt_cap_enabled: false, debt_cap_amount: 250 }, [
      debtor(10.1, "2026-12-20"), debtor(0, "2026-12-01"), debtor(5.2, "2026-12-10"),
    ]);
    const { data, error } = await loadOpenDebts(db);
    expect(error).toBeNull();
    expect(data?.items.map((d) => d.owed_since)).toEqual(["2026-12-10", "2026-12-20"]);
    expect(data).toMatchObject({ open_debt: 15.3, cap_enabled: false, cap_amount: 250 });
  });

  it.each([
    ["no settings row", null],
    ["a row with no cap", { debt_cap_enabled: null, debt_cap_amount: null }],
    ["a cap with no amount", { debt_cap_enabled: true, debt_cap_amount: null }],
  ])("reports a missing debt cap as an error, never a made-up limit (%s)", async (_name, settings) => {
    const { data, error } = await loadOpenDebts(fakeDb(settings));
    expect(data).toBeNull();
    expect(error).toBeInstanceOf(DebtCapMissingError);
    expect(error).toMatchObject({ code: "debt_cap_missing", name: "DebtCapMissingError" });
  });
});
