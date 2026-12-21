#!/usr/bin/env node
/**
 * Architectural invariant checks.
 *
 * Prose invariants get violated silently; these do not. Every finding an audit produces that can
 * be expressed mechanically should end up here, so the same defect never needs a human eye twice.
 *
 * Usage:
 *   node scripts/audit/check-invariants.mjs                 # fail on NEW violations only
 *   node scripts/audit/check-invariants.mjs --strict        # fail if any violation remains
 *   node scripts/audit/check-invariants.mjs --update-baseline
 *
 * The baseline records violations that already existed when a check was introduced, so a check can
 * be adopted before the debt behind it is paid. A phase that claims to fix one must shrink it.
 */
import { readFile, writeFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { ROOT, SCRIPT_ROOT, isCode, isSql, readableSql } from './rules/_shared.mjs';
import { checks } from './rules/index.mjs';

const BASELINE = path.join(SCRIPT_ROOT, 'scripts', 'audit', 'baseline.json');

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', '.next', 'coverage',
  '.migration-backup', '.turbo', 'playwright-report', 'test-results',
  '.claude', '.agent-runs', '.cache',
]);

const args = process.argv.slice(2);
const STRICT = args.includes('--strict');
const UPDATE = args.includes('--update-baseline');

async function walk(dir, out = []) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (e.name.startsWith('.') && e.name !== '.github') {
      if (SKIP_DIRS.has(e.name)) continue;
    }
    if (SKIP_DIRS.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) await walk(full, out);
    else out.push(full);
  }
  return out;
}

/* ------------------------------------------------------------------- main */

const key = (c, h) => `${c}|${h.file}|${h.text}`;

const files = [];
for (const f of await walk(ROOT)) {
  if (!isCode(f) && !isSql(f)) continue;
  try {
    const s = await stat(f);
    if (s.size > 2_000_000) continue;
    const text = await readFile(f, 'utf8');
    files.push({ file: f, text: isSql(f) ? readableSql(text) : text });
  } catch { /* unreadable, skip */ }
}

let baseline = [];
if (existsSync(BASELINE)) {
  try { baseline = JSON.parse(await readFile(BASELINE, 'utf8')).known ?? []; } catch { baseline = []; }
}
const known = new Set(baseline);

const all = [];
for (const c of checks) for (const h of c.run(files)) all.push({ check: c.id, why: c.why, ...h });

if (UPDATE) {
  const payload = { generated: new Date().toISOString(), known: all.map((h) => key(h.check, h)) };
  await writeFile(BASELINE, JSON.stringify(payload, null, 2) + '\n');
  console.log(`baseline updated: ${payload.known.length} known violation(s)`);
  process.exit(0);
}

const fresh = all.filter((h) => !known.has(key(h.check, h)));
const carried = all.length - fresh.length;

for (const c of checks) {
  const n = all.filter((h) => h.check === c.id).length;
  const f = fresh.filter((h) => h.check === c.id).length;
  console.log(`${f ? 'FAIL' : 'ok  '}  ${c.id.padEnd(32)} ${n} total, ${f} new`);
}

if (fresh.length) {
  console.log('\nNew violations:\n');
  for (const h of fresh) {
    console.log(`  [${h.check}] ${h.file}${h.line ? ':' + h.line : ''}`);
    console.log(`      ${h.text}`);
    console.log(`      why: ${h.why}\n`);
  }
}
if (carried) console.log(`${carried} violation(s) carried in baseline (run with --strict to fail on these).`);

if (fresh.length) { console.error(`\nFAILED: ${fresh.length} new violation(s).`); process.exit(1); }
if (STRICT && carried) { console.error(`\nFAILED (--strict): ${carried} baseline violation(s) remain.`); process.exit(1); }
console.log('\nAll invariant checks passed.');
