import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import { sentryVitePlugin } from "@sentry/vite-plugin";

const rawPort = process.env.PORT ?? "3000";
const port = Number(rawPort);
const basePath = process.env.BASE_PATH ?? "/";
// Sentry release = the deployed commit. Cloudflare Workers Builds sets WORKERS_CI_COMMIT_SHA
// at build time; Vite reads VITE_* after this file runs.
process.env.VITE_SENTRY_RELEASE ??=
  process.env.WORKERS_CI_COMMIT_SHA ?? process.env.CF_PAGES_COMMIT_SHA;
// Lets the app drop cached data of another build (lib/settings/context.tsx).
process.env.VITE_BUILD_ID ??= process.env.VITE_SENTRY_RELEASE ?? String(Date.now());

export default defineConfig({
  base: basePath,
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "preconnect-api-origins",
      transformIndexHtml() {
        const origins = new Set<string>();
        for (const raw of [process.env.VITE_SUPABASE_URL, process.env.VITE_API_URL]) {
          if (!raw) continue;
          try {
            const url = new URL(raw);
            if (url.protocol === "https:" || url.protocol === "http:") {
              origins.add(url.origin);
            }
          } catch {
            // ignore invalid env URLs
          }
        }
        return [...origins].map((href) => ({
          tag: "link",
          attrs: { rel: "preconnect", href, crossorigin: "" },
          injectTo: "head" as const,
        }));
      },
    },
    // Upload source maps only when the deploy has a token; otherwise the build is untouched.
    ...(process.env.SENTRY_AUTH_TOKEN
      ? [
          sentryVitePlugin({
            authToken: process.env.SENTRY_AUTH_TOKEN,
            org: process.env.SENTRY_ORG,
            project: process.env.SENTRY_PROJECT,
            release: { name: process.env.VITE_SENTRY_RELEASE },
            sourcemaps: { filesToDeleteAfterUpload: ["dist/public/**/*.map"] },
          }),
        ]
      : []),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
    },
    dedupe: ["react", "react-dom"],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    target: ["chrome107", "edge107", "firefox104", "safari16"],
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
    sourcemap: process.env.SENTRY_AUTH_TOKEN ? "hidden" : false,
    rollupOptions: {
      output: {
        // By path, not by entry name: listing "react-dom" caught only its index, so react-dom/client
        // (~170 KB) landed in the app's entry chunk and every deploy made visitors download it again.
        manualChunks(id) {
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return "vendor";
          if (/[\\/]node_modules[\\/]@tanstack[\\/]/.test(id)) return "vendor-query";
          if (/[\\/]node_modules[\\/]lucide-react[\\/]/.test(id)) return "vendor-icons";
          if (/[\\/]node_modules[\\/]@supabase[\\/]/.test(id)) return "vendor-supabase";
        },
      },
    },
  },
  server: {
    port,
    strictPort: true,
    host: "0.0.0.0",
    allowedHosts: true,
    // Proxy /api to the API server in dev (and E2E/CI). It makes
    // /api same-origin, so the SPA's apiUrl("/api/…")
    // calls work without CORS or a baked-in absolute URL. Target is overridable.
    proxy: {
      "/api": {
        target: process.env.VITE_API_PROXY_TARGET ?? "http://localhost:5000",
        changeOrigin: true,
      },
      "/ingest/static": {
        target: "https://eu-assets.i.posthog.com",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/ingest/, ""),
      },
      "/ingest/array": {
        target: "https://eu-assets.i.posthog.com",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/ingest/, ""),
      },
      "/ingest": {
        target: "https://eu.i.posthog.com",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/ingest/, ""),
      },
    },
    fs: {
      strict: true,
    },
  },
  preview: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
  },
});
