import { describe, it, expect } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildTargetR2Key, collectRows } from "../../src/scripts/migrate-storage-to-r2";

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

describe("collectRows pagination", () => {
  it("fetches every page beyond a single pageSize batch", async () => {
    const productImages = Array.from({ length: 5 }, (_, i) => ({
      id: `id-${i}`,
      store_id: STORE,
      url: `https://x.supabase.co/storage/v1/object/public/product-images/${STORE}/${i}.png`,
    }));
    const fakeSupabase = {
      from: (table: string) => ({
        select: () => ({
          order: () => ({
            range: (from: number, to: number) => {
              const slice = table === "product_images" ? productImages.slice(from, to + 1) : [];
              const res = Promise.resolve({ data: slice, error: null });
              return Object.assign(res, { eq: () => res });
            },
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    const rows = await collectRows(fakeSupabase, null, 2);
    expect(rows).toHaveLength(5);
    expect(rows.map((r) => r.id)).toEqual(["id-0", "id-1", "id-2", "id-3", "id-4"]);
  });
});
