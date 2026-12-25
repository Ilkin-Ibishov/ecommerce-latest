import { defineConfig } from "@playwright/experimental-ct-react";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

export default defineConfig({
  testDir: "./tests/components",
  // CI: same cap as playwright.config.ts. On the 8-core self-hosted runner the default (8 workers) made the
  // preview server drop a harness chunk now and then ("Failed to fetch dynamically imported module").
  workers: process.env.CI ? 3 : undefined,
  // CI: one retry. The preview server still drops a harness chunk now and then ("Failed to fetch dynamically
  // imported module"): 13 red runs between Dec 14 and Dec 21, each green on a rerun. A test that passes only on the
  // retry is listed as flaky in the report, so a real failure (red twice) still fails the job.
  retries: process.env.CI ? 1 : 0,
  use: {
    ctViteConfig: {
      // #319: CT builds with `configFile: false`, so without these the `@import "tailwindcss"` in src/index.css
      // compiles no utilities and a size, colour or `hidden` check tests nothing. CT adds its own React plugin only
      // when this list is empty, so react() goes in with tailwindcss().
      plugins: [react(), tailwindcss()],
      resolve: {
        alias: {
          "@": path.resolve(import.meta.dirname, "src"),
          "@assets": path.resolve(import.meta.dirname, "..", "..", "attached_assets"),
        },
      },
    },
  },
});
