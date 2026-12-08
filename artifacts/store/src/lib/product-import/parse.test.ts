import { describe, expect, it } from "vitest";
import { applyMapping, guessMapping, parseCsv, TEMPLATE_CSV } from "./parse";

describe("parseCsv", () => {
  it("handles quotes, commas in cells, CRLF and BOM", () => {
    expect(parseCsv('﻿sku,name\r\nA1,"Çay, qara ""premium"""\r\n')).toEqual([["sku", "name"], ["A1", 'Çay, qara "premium"']]);
  });
  it("detects the semicolon delimiter Excel writes", () => {
    expect(parseCsv("sku;price\nA1;12,5")).toEqual([["sku", "price"], ["A1", "12,5"]]);
  });
  it("skips blank lines and keeps newlines inside quotes", () => {
    expect(parseCsv('a,b\n\n"x\ny",z')).toEqual([["a", "b"], ["x\ny", "z"]]);
  });
  it("parses the downloadable template", () => {
    const rows = parseCsv(TEMPLATE_CSV);
    expect(rows).toHaveLength(5);
    expect(rows[3][11]).toBe("tee");
    expect(rows[1][9]).toBe("Yumşaq, 100% pambıq");
  });
});

describe("guessMapping and applyMapping", () => {
  it("maps Shopify headers", () => {
    const m = guessMapping(["Handle", "Title", "Variant SKU", "Variant Price", "Variant Inventory Qty", "Vendor", "Type"]);
    expect(m).toEqual({ 0: "handle", 1: "name", 2: "sku", 3: "price", 4: "stock", 5: "brand", 6: "category" });
  });
  it("uses each field once and builds API rows", () => {
    const m = guessMapping(["SKU", "Variant SKU", "Qiymət"]);
    expect(m).toEqual({ 0: "sku", 1: "", 2: "price" });
    expect(applyMapping([["A1", "x", " 5 "]], m)).toEqual([{ sku: "A1", price: "5" }]);
  });
});
