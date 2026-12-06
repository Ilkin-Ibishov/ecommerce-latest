/**
 * Test helper for fake Supabase query chains. storeDb() adds `.eq("store_id", ...)` right after
 * `.select()`, so a fake select result needs an `eq` that returns the same chain.
 * A result that already has its own `eq` is returned unchanged.
 */
export function withStoreEq<T extends object>(chain: T): T & { eq: (...args: unknown[]) => T } {
  const c = chain as T & { eq?: (...args: unknown[]) => T };
  if (!c.eq) c.eq = () => chain;
  return c as T & { eq: (...args: unknown[]) => T };
}
