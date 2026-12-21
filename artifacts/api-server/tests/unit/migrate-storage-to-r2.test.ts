import { describe, it, expect } from "vitest";
import { buildTargetR2Key } from "../../../../scripts/migrate-storage-to-r2";

const STORE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("buildTargetR2Key", () => {
  it("keeps store-prefixed Supabase paths intact", () => {
    expect(
      buildTargetR2Key(
        `https://x.supabase.co/storage/v1/object/public/product-images/${STORE}/img.webp`,
        STORE,
      ),
    ).toEqual({
      bucket: "product-images",
      oldPath: `${STORE}/img.webp`,
      r2Key: `${STORE}/img.webp`,
    });
  });

  it("prefixes legacy unprefixed paths with the row's storeId", () => {
    expect(
      buildTargetR2Key("https://x.supabase.co/storage/v1/object/public/site-assets/logos/old.png", STORE),
    ).toEqual({
      bucket: "site-assets",
      oldPath: "logos/old.png",
      r2Key: `${STORE}/logos/old.png`,
    });
  });

  it("skips objects prefixed with another store's UUID and external URLs", () => {
    expect(
      buildTargetR2Key(
        `https://x.supabase.co/storage/v1/object/public/site-assets/${OTHER}/logos/old.png`,
        STORE,
      ),
    ).toBeNull();
    expect(buildTargetR2Key("https://media.satio.website/a/b.png", STORE)).toBeNull();
  });
});
