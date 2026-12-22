import { randomUUID } from "node:crypto";
import { serviceClient } from "./store.js";

/**
 * A store of the test's own, reachable through the API by its verified host.
 *
 * Tests that create rows counted per store (store roles have a cap of 20, RB010) or change store-wide settings
 * must not share the first store: files run in parallel and in random order, so they would see each other's rows,
 * and a second run on the same database would start from the first run's leftovers. A new store per file starts
 * empty every time.
 *
 * Sign a user in to it with `loginTestUser(ORIGIN, phone, store.headers)` and send `store.headers` on every API
 * call. `db` is a service-role client; it bypasses RLS, so filter by `store_id` yourself.
 */
export interface TestStore {
  id: string;
  host: string;
  headers: { "X-Store-Host": string };
  db: ReturnType<typeof serviceClient>;
  /** Best effort: the store row stays when rows of its own still point to it (no cascade). A new run makes a new store. */
  remove(): Promise<void>;
}

export async function createTestStore(label: string): Promise<TestStore> {
  const id = randomUUID();
  const tag = `${label}-${id.slice(0, 8)}`;
  const host = `${tag}.store.test`;
  const db = serviceClient(id);
  const store = await db.from("stores").insert({ id, slug: tag, status: "active" });
  if (store.error) throw new Error(`[createTestStore] stores insert: ${store.error.message}`);
  const domain = await db.from("store_domains").insert({ store_id: id, hostname: host, verified_at: new Date().toISOString() });
  if (domain.error) throw new Error(`[createTestStore] store_domains insert: ${domain.error.message}`);
  return {
    id,
    host,
    headers: { "X-Store-Host": host },
    db,
    async remove() {
      await db.from("store_domains").delete().eq("store_id", id);
      await db.from("stores").delete().eq("id", id);
    },
  };
}
