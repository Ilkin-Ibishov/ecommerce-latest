import { describe, it, expect } from "vitest";
import { ownedStoragePath } from "../../src/lib/storage-path";
import { DEFAULT_STORE_ID } from "../helpers/store.js";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const FIRST = DEFAULT_STORE_ID;
const base = "https://x.supabase.co/storage/v1/object/public/site-assets/";

describe("ownedStoragePath", () => {
  it("returns the path of an object under the store's own prefix", () => {
    expect(ownedStoragePath(`${base}${A}/logos/1.png`, "site-assets", A)).toBe(`${A}/logos/1.png`);
  });
  it("refuses another store's object", () => {
    expect(ownedStoragePath(`${base}${B}/logos/1.png`, "site-assets", A)).toBeNull();
  });
  it("refuses path traversal and encoded traversal", () => {
    expect(ownedStoragePath(`${base}${A}/../${B}/1.png`, "site-assets", A)).toBeNull();
    expect(ownedStoragePath(`${base}${A}/%2e%2e/${B}/1.png`, "site-assets", A)).toBeNull();
  });
  it("lets only the first store delete legacy unprefixed objects", () => {
    expect(ownedStoragePath(`${base}logos/1.png`, "site-assets", FIRST)).toBe("logos/1.png");
    expect(ownedStoragePath(`${base}logos/1.png`, "site-assets", A)).toBeNull();
    expect(ownedStoragePath(`${base}${B}/1.png`, "site-assets", FIRST)).toBeNull();
  });
  it("returns null for foreign URLs and other buckets", () => {
    expect(ownedStoragePath("https://evil.example/a.png", "site-assets", A)).toBeNull();
    expect(ownedStoragePath(`https://x/storage/v1/object/public/other/${A}/1.png`, "site-assets", A)).toBeNull();
  });
});
