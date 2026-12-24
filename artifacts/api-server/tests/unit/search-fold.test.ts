import { describe, it, expect } from "vitest";
import { foldForSearch, matchesAllWords, searchWords } from "../../src/lib/search-fold";

// #673: the header suggestions compare categories with the same letters as search_products.
describe("foldForSearch", () => {
  it("folds Azerbaijani letters and capitals", () => {
    expect(foldForSearch("Hədiyyə QUTUSU İçi Şüşə Gül Çiçək Ölkə Ğ ı I")).toBe("hediyye qutusu ici suse gul cicek olke g i i");
  });

  it("folds ё like the database", () => {
    expect(foldForSearch("Ёлка")).toBe("елка");
  });
});

describe("searchWords", () => {
  it("splits on any space and drops empty words", () => {
    expect(searchWords("  Çiçək   buketi\t")).toEqual(["cicek", "buketi"]);
    expect(searchWords("   ")).toEqual([]);
  });
});

describe("matchesAllWords", () => {
  it("finds every word in any order, typed without Azerbaijani letters", () => {
    expect(matchesAllWords("Çiçək və Buketlər", searchWords("buket cicek"))).toBe(true);
    expect(matchesAllWords("Hədiyyə Qutuları", searchWords("hediyye"))).toBe(true);
  });

  it("needs every word", () => {
    expect(matchesAllWords("Hədiyyə Qutuları", searchWords("hediyye saat"))).toBe(false);
  });

  it("matches nothing for an empty query", () => {
    expect(matchesAllWords("Hədiyyə Qutuları", [])).toBe(false);
  });
});
