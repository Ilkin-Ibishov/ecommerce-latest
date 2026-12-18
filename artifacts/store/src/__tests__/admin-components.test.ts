import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import { escapeCSV } from "../components/admin/CSVExportButton";

function parseCSVField(field: string): string {
  if (field.length >= 2 && field[0] === '"' && field[field.length - 1] === '"') {
    return field.slice(1, -1).replace(/""/g, '"');
  }
  return field;
}

describe("CSVExportButton — escapeCSV()", () => {
  it("leaves plain values unchanged and wraps commas, quotes, newlines, and combinations", () => {
    expect(escapeCSV("")).toBe("");
    expect(escapeCSV("product123")).toBe("product123");
    expect(escapeCSV("a,b,c")).toBe('"a,b,c"');
    expect(escapeCSV('say "hello"')).toBe('"say ""hello"""');
    expect(escapeCSV("line1\nline2")).toBe('"line1\nline2"');
    expect(escapeCSV('has,comma "and" quote\nand newline')).toBe('"has,comma ""and"" quote\nand newline"');
  });

  it("property: escaped value round-trips (with formula neutralization) and wraps commas in quotes", () => {
    fc.assert(
      fc.property(fc.string(), (value) => {
        const escaped = escapeCSV(value);
        const expected = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
        expect(parseCSVField(escaped)).toBe(expected);
        if (escaped.includes(",")) {
          expect(escaped.startsWith('"') && escaped.endsWith('"')).toBe(true);
        }
      }),
      { numRuns: 100 },
    );
  });
});
