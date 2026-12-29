#!/usr/bin/env node
// Bundle size budget for the store/admin SPA. Run after `vite build` (CI job `bundle-size`).
// Measures what a first visit downloads before anything renders: the entry script, the chunks
// index.html preloads, and the CSS, gzipped. Fails when one passes its limit in bundle-budget.json.
// With source maps next to the chunks it also lists the biggest parts of the entry chunk, so a
// failing run says what grew. Dependency-free on purpose.
import { readFileSync, existsSync, appendFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const dist = process.argv[2] ?? join(here, "../../artifacts/store/dist/public");
const budget = JSON.parse(readFileSync(join(here, "bundle-budget.json"), "utf8"));
const html = readFileSync(join(dist, "index.html"), "utf8");

const attr = (re) => [...html.matchAll(re)].map((m) => m[1].replace(/^\//, ""));
const entry = attr(/<script[^>]*type="module"[^>]*src="([^"]+)"/g);
const preload = attr(/<link[^>]*rel="modulepreload"[^>]*href="([^"]+)"/g);
const css = attr(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g);

const kb = (n) => Math.round(n / 102.4) / 10;
const gz = (file) => gzipSync(readFileSync(join(dist, file)), { level: 9 }).length;
const sum = (files) => files.reduce((s, f) => s + gz(f), 0);

const rows = [
  ["entryJsGzipKb", "Entry script", sum(entry)],
  ["initialJsGzipKb", "All JS before first render", sum([...entry, ...preload])],
  ["cssGzipKb", "CSS", sum(css)],
];

let failed = false;
const lines = ["| What | gzip KB | Limit KB | |", "|---|---:|---:|---|"];
for (const [key, label, bytes] of rows) {
  const limit = budget[key];
  const over = kb(bytes) > limit;
  failed ||= over;
  lines.push(`| ${label} | ${kb(bytes)} | ${limit} | ${over ? "OVER" : "ok"} |`);
}
lines.push("", `Files: ${[...entry, ...preload, ...css].join(", ")}`);

// Lazy pages: what opening one adds on top of the first load (its chunk and the chunks it imports
// statically, from the Vite manifest; `vite build --manifest`).
const manifestPath = join(dist, ".vite/manifest.json");
if (budget.routes && existsSync(manifestPath)) {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const initial = new Set([...entry, ...preload, ...css]);
  lines.push("", "| Page (lazy) | adds gzip KB | Limit KB | |", "|---|---:|---:|---|");
  for (const [src, limit] of Object.entries(budget.routes)) {
    const base = src.split("/").pop().replace(/\.\w+$/, "");
    // A page Rollup merged into a shared chunk is listed under that chunk's name ("_AdminLayout-<hash>.js").
    const key = manifest[src] ? src : Object.keys(manifest).find((k) => k.startsWith(`_${base}-`));
    if (!key) {
      const near = Object.keys(manifest).filter((k) => k.includes(base)).slice(0, 3).join(", ") || "none";
      lines.push(`| ${src} | not in manifest (similar: ${near}) | ${limit} | OVER |`);
      failed = true;
      continue;
    }
    const files = new Set();
    const walk = (key) => {
      const m = manifest[key];
      if (!m || files.has(m.file)) return;
      files.add(m.file);
      for (const c of m.css ?? []) files.add(c);
      for (const i of m.imports ?? []) walk(i);
    };
    walk(key);
    const bytes = sum([...files].filter((f) => !initial.has(f)));
    const over = kb(bytes) > limit;
    failed ||= over;
    lines.push(`| ${src} | ${kb(bytes)} | ${limit} | ${over ? "OVER" : "ok"} |`);
  }
}

// Biggest parts of the entry chunk, by minified bytes attributed through its source map.
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function decodeSegment(s) {
  const out = [];
  let v = 0;
  let shift = 0;
  for (const ch of s) {
    const d = B64.indexOf(ch);
    v += (d & 31) << shift;
    if (d & 32) { shift += 5; continue; }
    out.push(v & 1 ? -(v >> 1) : v >> 1);
    v = 0;
    shift = 0;
  }
  return out;
}
// node_modules grouped by package, app code by its folder under src/ (two levels).
function groupOf(source) {
  const name = source.replace(/\\/g, "/");
  const pkg = name.match(/node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?((?:@[^/]+\/)?[^/]+)/);
  if (pkg) return `npm:${pkg[1]}`;
  return name.match(/src\/((?:[^/]+\/){0,2}[^/]+)/)?.[1] ?? name;
}

const map = entry[0] && join(dist, `${entry[0]}.map`);
if (map && existsSync(map)) {
  const { sources, mappings } = JSON.parse(readFileSync(map, "utf8"));
  const code = readFileSync(join(dist, entry[0]), "utf8").split("\n");
  const bytes = new Map();
  let src = 0;
  mappings.split(";").forEach((line, li) => {
    let col = 0;
    const starts = (line ? line.split(",") : []).map((seg) => {
      const f = decodeSegment(seg);
      col += f[0];
      if (f.length > 1) src += f[1];
      return [col, f.length > 1 ? src : -1];
    });
    starts.forEach(([c, s], i) => {
      if (s < 0) return;
      const end = i + 1 < starts.length ? starts[i + 1][0] : (code[li]?.length ?? c);
      const key = groupOf(sources[s]);
      bytes.set(key, (bytes.get(key) ?? 0) + end - c);
    });
  });
  const top = [...bytes].sort((a, b) => b[1] - a[1]).slice(0, 40);
  lines.push("", "Biggest parts of the entry chunk (minified KB, before gzip):", "", "| Part | KB |", "|---|---:|");
  for (const [k, v] of top) lines.push(`| ${k} | ${kb(v)} |`);
}

const report = lines.join("\n");
console.log(report);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Bundle size\n\n${report}\n`);
if (failed) {
  console.error("\nBundle budget exceeded. Lazy-load the new code, or raise the limit in scripts/perf/bundle-budget.json with a reason in the PR.");
  process.exit(1);
}
