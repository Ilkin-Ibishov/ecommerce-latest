import { describe, it, expect } from "vitest";
import { ownedStoragePath, ownedR2Path, parseOwnedStorageObject } from "../../src/lib/storage-path";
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
    expect(ownedStoragePath(`https://evil.example/?q=/storage/v1/object/public/site-assets/${A}/1.png`, "site-assets", A)).toBeNull();
    expect(ownedStoragePath(`http://x.supabase.co/storage/v1/object/public/site-assets/${A}/1.png`, "site-assets", A)).toBeNull();
    expect(ownedStoragePath(`https://user:pass@x.supabase.co/storage/v1/object/public/site-assets/${A}/1.png`, "site-assets", A)).toBeNull();
  });
  it("enforces exact supabaseUrl origin when provided", () => {
    const supa = "https://proj.supabase.co";
    expect(ownedStoragePath(`${supa}/storage/v1/object/public/site-assets/${A}/1.png`, "site-assets", A, supa)).toBe(`${A}/1.png`);
    expect(ownedStoragePath(`https://evil.internal/storage/v1/object/public/site-assets/${A}/1.png`, "site-assets", A, supa)).toBeNull();
    expect(ownedStoragePath(`${supa}/storage/v1/object/public/site-assets/${A}/1.png`, "site-assets", A, null)).toBeNull();
  });
  it("allows local http://127.0.0.1 or http://localhost ONLY when supabaseUrl matches that local origin", () => {
    const localIp = "http://127.0.0.1:54321";
    const localHost = "http://localhost:54321";
    expect(ownedStoragePath(`${localIp}/storage/v1/object/public/site-assets/${A}/1.png`, "site-assets", A, localIp)).toBe(`${A}/1.png`);
    expect(ownedStoragePath(`${localHost}/storage/v1/object/public/site-assets/${A}/1.png`, "site-assets", A, localHost)).toBe(`${A}/1.png`);
    expect(ownedStoragePath(`${localIp}/storage/v1/object/public/site-assets/${A}/1.png`, "site-assets", A, "https://proj.supabase.co")).toBeNull();
    expect(ownedStoragePath(`${localIp}/storage/v1/object/public/site-assets/${A}/1.png`, "site-assets", A)).toBeNull();
    expect(ownedStoragePath(`http://proj.supabase.co/storage/v1/object/public/site-assets/${A}/1.png`, "site-assets", A, "http://proj.supabase.co")).toBeNull();
  });
});

const R2_BASE = "https://media.satio.website";

describe("ownedR2Path", () => {
  it("returns key when URL matches R2 base and store prefix (case-insensitive UUID)", () => {
    expect(ownedR2Path(`${R2_BASE}/${A}/products/1.webp`, R2_BASE, A)).toBe(`${A}/products/1.webp`);
    expect(ownedR2Path(`${R2_BASE}/${A.toUpperCase()}/products/1.webp`, R2_BASE, A)).toBe(`${A.toUpperCase()}/products/1.webp`);
  });

  it("refuses another store, lookalike prefix, and unprefixed first-store paths", () => {
    expect(ownedR2Path(`${R2_BASE}/${B}/products/1.webp`, R2_BASE, A)).toBeNull();
    expect(ownedR2Path(`${R2_BASE}/${A}-copy/products/1.webp`, R2_BASE, A)).toBeNull();
    expect(ownedR2Path(`${R2_BASE}/logos/1.png`, R2_BASE, FIRST)).toBeNull();
  });

  it("refuses traversal, backslash, and foreign origins", () => {
    expect(ownedR2Path(`${R2_BASE}/${A}/../${B}/1.png`, R2_BASE, A)).toBeNull();
    expect(ownedR2Path(`${R2_BASE}/${A}/%2e%2e/${B}/1.png`, R2_BASE, A)).toBeNull();
    expect(ownedR2Path(`${R2_BASE}/${A}\\1.png`, R2_BASE, A)).toBeNull();
    expect(ownedR2Path(`https://evil.example/${A}/1.png`, R2_BASE, A)).toBeNull();
  });
});

describe("parseOwnedStorageObject", () => {
  it("identifies R2 and both Supabase buckets for the owning store", () => {
    expect(parseOwnedStorageObject(`${R2_BASE}/${A}/logos/1.png`, A, R2_BASE)).toEqual({
      provider: "r2",
      key: `${A}/logos/1.png`,
    });
    expect(parseOwnedStorageObject(`${base}${A}/logos/1.png`, A, R2_BASE)).toEqual({
      provider: "supabase",
      bucket: "site-assets",
      path: `${A}/logos/1.png`,
    });
    expect(
      parseOwnedStorageObject(`https://x.supabase.co/storage/v1/object/public/product-images/${A}/1.png`, A, R2_BASE),
    ).toEqual({
      provider: "supabase",
      bucket: "product-images",
      path: `${A}/1.png`,
    });
    expect(parseOwnedStorageObject(`https://external.example.com/${A}/1.png`, A, R2_BASE)).toBeNull();
  });
});
