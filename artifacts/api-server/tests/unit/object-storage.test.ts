import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({
  supaListBuckets: vi.fn(async () => ({ data: [{ name: "product-images" }], error: null })),
  supaUpload: vi.fn(async () => ({ error: null })),
  supaRemove: vi.fn(async () => ({ error: null })),
  r2Put: vi.fn(async (key: string) => `https://media.satio.website/${key}`),
  r2Delete: vi.fn(async () => {}),
  r2DeleteByPrefix: vi.fn(async () => 3),
}));

vi.mock("../../src/lib/supabase", () => ({
  getAdminSupabase: () => ({
    storage: {
      listBuckets: mocks.supaListBuckets,
      createBucket: async () => ({ error: null }),
      from: () => ({
        upload: mocks.supaUpload,
        getPublicUrl: (key: string) => ({
          data: { publicUrl: `https://x.supabase.co/storage/v1/object/public/site-assets/${key}` },
        }),
        remove: mocks.supaRemove,
      }),
    },
  }),
}));

vi.mock("../../src/lib/r2-client", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../../src/lib/r2-client")>();
  return {
    ...orig,
    createR2Client: (cfg: { publicUrl: string }) => ({
      publicUrl: cfg.publicUrl.replace(/\/+$/, ""),
      putObject: mocks.r2Put,
      headObject: async () => true,
      deleteObject: mocks.r2Delete,
      listKeysByPrefix: async () => [],
      deleteByPrefix: mocks.r2DeleteByPrefix,
    }),
  };
});

import {
  uploadObject,
  deleteOwnedObjectByUrl,
  purgeR2StorePrefix,
  resetObjectStorageCache,
} from "../../src/lib/object-storage";

const STORE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function setR2Env(enabled: boolean) {
  const keys = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "R2_PUBLIC_URL"];
  if (!enabled) {
    for (const k of keys) delete process.env[k];
    return;
  }
  process.env.R2_ACCOUNT_ID = "acc";
  process.env.R2_ACCESS_KEY_ID = "key";
  process.env.R2_SECRET_ACCESS_KEY = "sec";
  process.env.R2_BUCKET = "satio-media-test";
  process.env.R2_PUBLIC_URL = "https://media.satio.website";
}

beforeEach(() => {
  vi.clearAllMocks();
  resetObjectStorageCache();
  setR2Env(false);
});

afterEach(() => {
  resetObjectStorageCache();
  setR2Env(false);
});

describe("object-storage", () => {
  it("falls back to Supabase Storage when R2 env vars are unset", async () => {
    const url = await uploadObject({
      key: `${STORE}/logos/1.png`,
      body: Buffer.from("png"),
      contentType: "image/png",
      supabaseBucket: "site-assets",
    });
    expect(url).toBe(`https://x.supabase.co/storage/v1/object/public/site-assets/${STORE}/logos/1.png`);
    expect(mocks.supaUpload).toHaveBeenCalledTimes(1);
    expect(mocks.r2Put).not.toHaveBeenCalled();
  });

  it("writes to R2 when R2 env vars are configured", async () => {
    setR2Env(true);
    const url = await uploadObject({
      key: `${STORE}/products/1.webp`,
      body: Buffer.from("webp"),
      contentType: "image/webp",
      supabaseBucket: "site-assets",
    });
    expect(url).toBe(`https://media.satio.website/${STORE}/products/1.webp`);
    expect(mocks.r2Put).toHaveBeenCalledTimes(1);
    expect(mocks.supaUpload).not.toHaveBeenCalled();
  });

  it("routes deletes by URL origin and enforces storeId ownership", async () => {
    setR2Env(true);

    expect(await deleteOwnedObjectByUrl(`https://media.satio.website/${STORE}/products/1.webp`, STORE)).toBe(true);
    expect(mocks.r2Delete).toHaveBeenCalledWith(`${STORE}/products/1.webp`);

    expect(
      await deleteOwnedObjectByUrl(
        `https://x.supabase.co/storage/v1/object/public/product-images/${STORE}/2.jpg`,
        STORE,
      ),
    ).toBe(true);
    expect(mocks.supaRemove).toHaveBeenCalledWith([`${STORE}/2.jpg`]);

    expect(await deleteOwnedObjectByUrl(`https://media.satio.website/${OTHER}/products/1.webp`, STORE)).toBe(false);
    expect(mocks.r2Delete).toHaveBeenCalledTimes(1);
  });

  it("purges R2 prefix only when R2 is configured and rejects invalid storeId", async () => {
    await expect(purgeR2StorePrefix("")).rejects.toThrow(/Invalid storeId/);
    await expect(purgeR2StorePrefix("../other")).rejects.toThrow(/Invalid storeId/);
    expect(await purgeR2StorePrefix(STORE)).toBe(0);
    setR2Env(true);
    expect(await purgeR2StorePrefix(STORE)).toBe(3);
    expect(mocks.r2DeleteByPrefix).toHaveBeenCalledWith(`${STORE}/`);
  });

  it("checks product-images bucket existence only once per process on Supabase fallback", async () => {
    await uploadObject({ key: `${STORE}/uploads/a.png`, body: Buffer.from("a"), contentType: "image/png", supabaseBucket: "product-images" });
    await uploadObject({ key: `${STORE}/uploads/b.png`, body: Buffer.from("b"), contentType: "image/png", supabaseBucket: "product-images" });
    expect(mocks.supaListBuckets).toHaveBeenCalledTimes(1);
  });
});
