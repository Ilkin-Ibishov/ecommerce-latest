#!/usr/bin/env node
/**
 * Size budget for the markdown that agents read. Per-session files are loaded into every thread, so
 * each extra KB is paid for on every run; the total bounds what a "read the docs" task can cost.
 * Archive files are ignored (docs/archive/ is hidden from search by .ignore).
 * Dependency-free so it runs before install. Raise a budget only with the owner's agreement.
 */
import { execSync } from 'node:child_process';
import { statSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const files = execSync('git ls-files "*.md"', { cwd: ROOT, encoding: 'utf8' })
  .split('\n').filter((f) => f && !f.startsWith('docs/archive/'));
const size = (f) => statSync(path.join(ROOT, f)).size;

const TOTAL_BUDGET = 365_000; // 350 KB until 2026-12-13; raised for the slice process (S0)
const perFile = [
  { test: (f) => f === 'AGENTS.md' || f === 'docs/STATUS.md', max: 5_000, why: 'loaded in every session' },
  { test: (f) => /(^|\/)AGENTS\.md$/.test(f), max: 4_000, why: 'loaded when its folder is touched' },
  { test: (f) => f.startsWith('.claude/skills/') || f.startsWith('.claude/agents/'), max: 7_000, why: 'skills and agents' },
];

const errors = [];
for (const f of files) {
  const rule = perFile.find((r) => r.test(f));
  if (rule && size(f) > rule.max) errors.push(`${f}: ${size(f)} B > ${rule.max} B (${rule.why})`);
}
const total = files.reduce((n, f) => n + size(f), 0);
if (total > TOTAL_BUDGET) errors.push(`non-archive .md total ${total} B > ${TOTAL_BUDGET} B: move finished notes to docs/archive/`);

if (errors.length) { console.error('docs size budget exceeded:\n' + errors.join('\n')); process.exit(1); }
console.log(`docs size ok: ${total} B of ${TOTAL_BUDGET} B across ${files.length} non-archive files`);
