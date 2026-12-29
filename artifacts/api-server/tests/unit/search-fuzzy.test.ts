import { describe, it, expect } from "vitest";
import {
  damerauLevenshtein,
  extractFuzzyWords,
  maxTypoDistance,
  rankFuzzyCategories,
  rankFuzzyProducts,
  scoreFuzzyCandidate,
} from "../../src/lib/search-fuzzy";
import { searchWords } from "../../src/lib/search-fold";

// #707: typo-tolerant fallback for common mobile typos after exact search returns 0 rows.
const CATALOG = [
  { id: "p1", title: "Qızılı Premium Hədiyyə Qutusu", description: "Şokolad və ətirli şam", brand: "Zqgold" },
  { id: "p2", title: "Qızıl Üzük", description: "585 əyar", brand: null },
  { id: "p3", title: "Qırmızı Qızılgül Buketi", description: "Çiçək", brand: null },
  { id: "p4", title: "Aromatik Şam Dəsti", description: "Hədiyyə üçün uyğundur", brand: null },
  { id: "p5", title: "Qızdırıcı Çaydan", description: "Mətbəx texnikası", brand: null },
  { id: "p6", title: "Dəri Çanta", description: "Qara rəng", brand: null },
];

const getFields = (p: (typeof CATALOG)[number]) => ({
  id: p.id,
  title: p.title,
  haystack: [p.brand, p.title, p.description].filter(Boolean).join(" "),
});

describe("damerauLevenshtein", () => {
  it("counts exact, insert, delete, substitute and adjacent swap", () => {
    expect(damerauLevenshtein("hediyye", "hediyye")).toBe(0);
    expect(damerauLevenshtein("hediye", "hediyye")).toBe(1);
    expect(damerauLevenshtein("hediyyee", "hediyye")).toBe(1);
    expect(damerauLevenshtein("hediyya", "hediyye")).toBe(1);
    expect(damerauLevenshtein("qziil", "qizil")).toBe(1);
  });
});

describe("maxTypoDistance", () => {
  it("disables fuzzy matching on words shorter than 4 chars or longer than 32 chars", () => {
    expect(maxTypoDistance(2)).toBe(0);
    expect(maxTypoDistance(3)).toBe(0);
    expect(maxTypoDistance(4)).toBe(1);
    expect(maxTypoDistance(6)).toBe(1);
    expect(maxTypoDistance(7)).toBe(2);
    expect(maxTypoDistance(32)).toBe(2);
    expect(maxTypoDistance(33)).toBe(0);
  });

  it("supports early exit when distance exceeds maxDist", () => {
    expect(damerauLevenshtein("hediye", "hediyye", 1)).toBe(1);
    expect(damerauLevenshtein("zxqwvbnm", "hediyye", 2)).toBe(3);
  });
});

describe("rankFuzzyProducts (#707 common mobile typos)", () => {
  it("matches 'hediye' (missing one y) to Hədiyyə products, title before description", () => {
    const ids = rankFuzzyProducts(CATALOG, "hediye", getFields, 10).map((p) => p.id);
    expect(ids).toEqual(["p1", "p4"]);
  });

  it("matches 'hədiye' (with ə, missing one y) to Hədiyyə products", () => {
    const ids = rankFuzzyProducts(CATALOG, "hədiye", getFields, 10).map((p) => p.id);
    expect(ids).toEqual(["p1", "p4"]);
  });

  it("matches 'qizl' (missing i) to Qızıl / Qızılı / Qızılgül without matching 'Qızdırıcı'", () => {
    const ids = rankFuzzyProducts(CATALOG, "qizl", getFields, 10).map((p) => p.id);
    expect(ids[0]).toBe("p2"); // whole-word "Qızıl" beats prefix matches
    expect(ids).toContain("p1"); // "Qızılı"
    expect(ids).toContain("p3"); // "Qızılgül"
    expect(ids).not.toContain("p5"); // "Qızdırıcı" must not match "qizl"
    expect(ids).not.toContain("p6"); // "Dəri Çanta"
  });

  it("matches adjacent transposition typos like 'qziil'", () => {
    const ids = rankFuzzyProducts(CATALOG, "qziil", getFields, 10).map((p) => p.id);
    expect(ids[0]).toBe("p2");
    expect(ids).toContain("p1");
  });

  it("matches longer words with typos like 'qizilgu' and 'sokolat'", () => {
    expect(rankFuzzyProducts(CATALOG, "qizilgu", getFields, 10).map((p) => p.id)[0]).toBe("p3");
    expect(rankFuzzyProducts(CATALOG, "sokolat", getFields, 10).map((p) => p.id)).toEqual(["p1"]);
  });

  it("keeps exact folded matches unchanged and ranked first", () => {
    expect(rankFuzzyProducts(CATALOG, "hediyye qutusu", getFields, 10).map((p) => p.id)).toEqual(["p1"]);
    const exactScore = scoreFuzzyCandidate(searchWords("hediyye"), "Hədiyyə Qutusu", "Hədiyyə Qutusu");
    const fuzzyScore = scoreFuzzyCandidate(searchWords("hediye"), "Hədiyyə Qutusu", "Hədiyyə Qutusu");
    expect(exactScore).not.toBeNull();
    expect(fuzzyScore).not.toBeNull();
    expect(exactScore!).toBeGreaterThan(fuzzyScore!);
  });

  it("matches multi-word queries when one word has a typo", () => {
    expect(rankFuzzyProducts(CATALOG, "hediye qutusu", getFields, 10).map((p) => p.id)).toEqual(["p1"]);
    expect(rankFuzzyProducts(CATALOG, "qizl uzuk", getFields, 10).map((p) => p.id)).toEqual(["p2"]);
  });

  it("returns no false positives for unrelated gibberish, missing second word, or short typos", () => {
    expect(rankFuzzyProducts(CATALOG, "zxqwvbnm", getFields, 10)).toEqual([]);
    expect(rankFuzzyProducts(CATALOG, "asdfgh", getFields, 10)).toEqual([]);
    expect(rankFuzzyProducts(CATALOG, "xyz123", getFields, 10)).toEqual([]);
    expect(rankFuzzyProducts(CATALOG, "hediye saat", getFields, 10)).toEqual([]);
    expect(rankFuzzyProducts(CATALOG, "qiz", getFields, 10).map((p) => p.id)).toEqual(["p3", "p5", "p2", "p1"]); // exact substring only, sorted by title
    expect(rankFuzzyProducts(CATALOG, "qim", getFields, 10)).toEqual([]); // no fuzzy for 3 chars ("qiz"/"qir" only match exact substring)
  });

  it("respects the requested limit", () => {
    expect(rankFuzzyProducts(CATALOG, "qizl", getFields, 2)).toHaveLength(2);
    expect(rankFuzzyProducts(CATALOG, "hediye", getFields, 0)).toEqual([]);
  });

  it("handles punctuation in queries like 'qizl,' and 'hediye-qutu'", () => {
    expect(rankFuzzyProducts(CATALOG, "qizl,", getFields, 10).map((p) => p.id)[0]).toBe("p2");
    expect(rankFuzzyProducts(CATALOG, "hediye-qutu", getFields, 10).map((p) => p.id)).toEqual(["p1"]);
  });

  it("deduplicates and caps query words and stays fast for 50 repeated words over 1,000 products", () => {
    expect(extractFuzzyWords("hediye ".repeat(50))).toEqual(["hediye"]);
    expect(extractFuzzyWords("a".repeat(200))).toEqual([]);
    expect(extractFuzzyWords("bir iki uc dord bes alti yeddi")).toHaveLength(5);

    const largeCatalog = Array.from({ length: 1000 }, (_, i) => ({
      id: `item-${i}`,
      title: `Məhsul ${i} Qızılı Hədiyyə Qutusu Aromatik Şam`,
      description: "Şokolad və ətirli şam dəsti hədiyyə hədiyyə hədiyyə",
      brand: "Zqgold",
    }));

    rankFuzzyProducts(largeCatalog.slice(0, 10), "hediye", getFields, 5); // warm up JIT
    const start = performance.now();
    const results = rankFuzzyProducts(largeCatalog, "hediye ".repeat(50), getFields, 24);
    const elapsedMs = performance.now() - start;

    expect(results).toHaveLength(24);
    expect(elapsedMs).toBeLessThan(250);
  });

  it("stays fast for 5 unique non-matching fuzzy words over 1,000 products (worst-case DP)", () => {
    const largeCatalog = Array.from({ length: 1000 }, (_, i) => ({
      id: `item-${i}`,
      title: `Məhsul ${i} Qızılı Hədiyyə Qutusu Aromatik Şam`,
      description: "Şokolad və ətirli şam dəsti çiçək buketi",
      brand: "Zqgold",
    }));

    const start = performance.now();
    const results = rankFuzzyProducts(largeCatalog, "zxqwvb asdfgh qwerty poiuyt mnbvcx", getFields, 24);
    const elapsedMs = performance.now() - start;

    expect(results).toEqual([]);
    expect(elapsedMs).toBeLessThan(250);
  });
});

describe("rankFuzzyCategories", () => {
  const categories = [
    { id: "c1", title: "Hədiyyə Qutuları" },
    { id: "c2", title: "Qızıl Bəzəklər" },
    { id: "c3", title: "Ətirlər" },
  ];

  it("finds categories matching common typos and rejects gibberish", () => {
    expect(rankFuzzyCategories(categories, "hediye", (c) => c.title, 3).map((c) => c.id)).toEqual(["c1"]);
    expect(rankFuzzyCategories(categories, "hədiye", (c) => c.title, 3).map((c) => c.id)).toEqual(["c1"]);
    expect(rankFuzzyCategories(categories, "qizl", (c) => c.title, 3).map((c) => c.id)).toEqual(["c2"]);
    expect(rankFuzzyCategories(categories, "zxqwvbnm", (c) => c.title, 3)).toEqual([]);
  });
});
