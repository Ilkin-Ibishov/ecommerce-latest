import { describe, expect, it, beforeEach } from "vitest";
import {
  clearProductDraft,
  draftStorageKey,
  hasDraftContent,
  readProductDraft,
  writeProductDraft,
  type ProductDraft,
} from "../pages/admin/product-form/product-draft";
import { defaultTranslations } from "../pages/admin/product-form/constants";

function makeDraft(overrides: Partial<ProductDraft> = {}): ProductDraft {
  return {
    sku: "",
    slug: "",
    priceInput: "",
    originalPriceInput: "",
    brand: "",
    stock: 0,
    costInput: "",
    costIsFree: false,
    sortOrder: 0,
    isFeatured: false,
    isOnSale: false,
    isDeal: false,
    translations: defaultTranslations,
    images: [],
    categoryIds: [],
    specs: [],
    ...overrides,
  };
}

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => {
      map.delete(k);
    },
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe("product-form draft persistence (#403)", () => {
  let storage: Storage;

  beforeEach(() => {
    storage = makeMemoryStorage();
  });

  it("keys drafts by both storeId and userId", () => {
    expect(draftStorageKey("s1", "u1")).not.toBe(draftStorageKey("s2", "u1"));
    expect(draftStorageKey("s1", "u1")).not.toBe(draftStorageKey("s1", "u2"));
  });

  it("restores saved fields and clears them on discard/save", () => {
    const draft = makeDraft({
      slug: "iphone-16",
      priceInput: "1899",
      costInput: "1500",
      brand: "Apple",
      stock: 4,
      translations: [{ lang_code: "az", title: "iPhone 16", description: "Yeni" }],
      categoryIds: ["cat-1"],
      specs: [{ key: "RAM", value: "8 GB" }],
    });

    expect(hasDraftContent(makeDraft())).toBe(false);
    expect(hasDraftContent(draft)).toBe(true);

    writeProductDraft("s1", "u1", draft, storage);
    expect(readProductDraft("s1", "u1", storage)).toEqual(draft);

    // Not shared across stores or users
    expect(readProductDraft("s2", "u1", storage)).toBeNull();
    expect(readProductDraft("s1", "u2", storage)).toBeNull();

    clearProductDraft("s1", "u1", storage);
    expect(readProductDraft("s1", "u1", storage)).toBeNull();
  });

  it("removes stored draft if writing an empty form", () => {
    writeProductDraft("s1", "u1", makeDraft({ slug: "temp" }), storage);
    expect(readProductDraft("s1", "u1", storage)).not.toBeNull();

    writeProductDraft("s1", "u1", makeDraft(), storage);
    expect(readProductDraft("s1", "u1", storage)).toBeNull();
  });

  it("returns null on corrupted JSON instead of crashing", () => {
    storage.setItem(draftStorageKey("s1", "u1"), "{not-json");
    expect(readProductDraft("s1", "u1", storage)).toBeNull();
  });
});
