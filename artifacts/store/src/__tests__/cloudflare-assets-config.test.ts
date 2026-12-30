import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const read = (file: string) => readFileSync(path.resolve(import.meta.dirname, "../..", file), "utf-8").replace(/\r\n/g, "\n");

describe("Cloudflare static assets", () => {
  it("caches the hashed /assets/* files for good", () => {
    expect(read("public/_headers")).toMatch(/^\/assets\/\*\n\s+Cache-Control: public, max-age=31536000, immutable$/m);
  });

  it("answers a missing file with a 404, never the SPA page", () => {
    expect(read("../../wrangler.jsonc")).toContain('"not_found_handling": "none"');
  });
});
