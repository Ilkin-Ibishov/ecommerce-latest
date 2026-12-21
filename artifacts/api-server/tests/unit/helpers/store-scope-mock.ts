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

/**
 * Wraps a fake `from(table)` result so the store filter that storeDb() adds right after
 * select/update/delete is transparent: `.eq("store_id", ...)` returns the same chain without
 * reaching the fake's own `eq` handlers, which keep seeing only the route's own filters.
 */
export function scopeStoreFilter<T>(builder: T): T {
  if (builder === null || typeof builder !== "object") return builder;
  const b = builder as Record<string, unknown>;
  return new Proxy(b, {
    get(target, prop) {
      const value = target[prop as string];
      if (typeof value !== "function" || !["select", "update", "delete"].includes(String(prop))) return value;
      return (...args: unknown[]) => {
        const chain = (value as (...a: unknown[]) => unknown).apply(target, args);
        if (chain === null || typeof chain !== "object") return chain;
        const c = chain as Record<string, unknown>;
        const wrapped: unknown = new Proxy(c, {
          get(t, p) {
            if (p === "eq") {
              return (col: unknown, ...rest: unknown[]) =>
                col === "store_id" ? wrapped : (t.eq as (...a: unknown[]) => unknown)(col, ...rest);
            }
            return t[p as string];
          },
        });
        return wrapped;
      };
    },
  }) as T;
}
