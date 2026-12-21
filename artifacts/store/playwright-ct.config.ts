import { defineConfig } from "@playwright/experimental-ct-react";
import path from "path";

export default defineConfig({
  testDir: "./tests/components",
  // CI: same cap as playwright.config.ts. On the 8-core self-hosted runner the default (8 workers) made the
  // preview server drop a harness chunk now and then ("Failed to fetch dynamically imported module").
  workers: process.env.CI ? 3 : undefined,
  use: {
    ctViteConfig: {
      resolve: {
        alias: {
          "@": path.resolve(import.meta.dirname, "src"),
          "@assets": path.resolve(import.meta.dirname, "..", "..", "attached_assets"),
        },
      },
    },
  },
});
