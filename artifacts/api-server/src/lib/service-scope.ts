/**
 * The scope of a service-role client (#367, docs/archive/design-notes/service-role-fail-closed.md).
 *
 * A store id makes the client send `x-store-id`, so the database holds every write and row check to that store.
 * PLATFORM_SCOPE is the one way to get a client without a store: host lookups before a store is known and
 * platform jobs that read or write across stores. The `admin-client-allow-list` invariant lists the files that may
 * use it, and once the database fails closed a write it lets through can touch only tables without a store guard.
 */
export const PLATFORM_SCOPE: unique symbol = Symbol("platform-scope");

export type ServiceScope = string | typeof PLATFORM_SCOPE;
