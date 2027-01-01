import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { rpcAllowedForStore } from "../../src/lib/store-rpc";
import { FIRST_STORE_ID } from "../../src/lib/store-scope";

// S16 review finding A7: set_pickup_order_delivered was called through the store-scoped client but missing from
// the RPC registry, so every pickup hand-over answered 500 while its handler test (a mocked client) stayed green.
// Every RPC the API calls by name must be in the registry. Platform code uses the service-role client directly
// and is not checked by the registry, so it is left out here.
const SRC = resolve(__dirname, "../../src");
const PLATFORM = [join("lib", "platform"), join("routes", "platform")];
const STORE = "cccccccc-0000-4000-8000-000000000003";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return path.endsWith(".ts") ? [path] : [];
  });
}

function calledRpcNames(): Map<string, string> {
  const found = new Map<string, string>();
  // callAdminRpc(client, "name", ...) too: #785's admin_delete_variant went through it and was missed (500 on test).
  const call = /(?:\.rpc|callRpc|callAdminRpc)\(\s*(?:[A-Za-z_.]+(?:\([A-Za-z_]*\))?,\s*)?["']([a-z0-9_]+)["']/g;
  for (const path of files(SRC)) {
    const rel = relative(SRC, path);
    if (PLATFORM.some((p) => rel.startsWith(p))) continue;
    for (const m of readFileSync(path, "utf8").matchAll(call)) found.set(m[1], rel);
  }
  return found;
}

describe("RPC registry covers every RPC the API calls", () => {
  it("finds the calls it is meant to check", () => {
    const names = calledRpcNames();
    expect(names.has("set_pickup_order_delivered")).toBe(true);
    expect(names.has("admin_delete_variant")).toBe(true);
    expect(names.has("merge_guest_cart")).toBe(true);
    expect(names.size).toBeGreaterThan(40);
  });

  it("has an entry for each called RPC", () => {
    const missing = [...calledRpcNames()]
      .filter(([name]) => !rpcAllowedForStore(name, FIRST_STORE_ID) && !rpcAllowedForStore(name, STORE))
      .map(([name, file]) => `${name} (${file})`);
    expect(missing).toEqual([]);
  });
});
