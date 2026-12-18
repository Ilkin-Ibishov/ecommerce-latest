#!/usr/bin/env node
/**
 * Targeted pre-PR verification based on changed files.
 *
 * Runs cheap repo invariants first, then only the checks relevant to the diff
 * (docs indexes/sizes, migration timestamp & snapshot pairing, typecheck, and
 * targeted Vitest runs for changed test files).
 *
 * Usage:
 *   node scripts/agent/preflight.mjs [--base origin/main] [--full-tests] [--skip-typecheck]
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const baseIdx = args.indexOf('--base');
const BASE = baseIdx > -1 && args[baseIdx + 1] ? args[baseIdx + 1] : 'origin/main';
const FULL_TESTS = args.includes('--full-tests');
const SKIP_TYPECHECK = args.includes('--skip-typecheck');

function run(cmd, cmdArgs, label) {
  console.log(`\n==> ${label}`);
  if (process.platform === 'win32' && cmd !== 'node') {
    execFileSync('cmd.exe', ['/d', '/s', '/c', cmd, ...cmdArgs], { cwd: ROOT, stdio: 'inherit' });
    return;
  }
  execFileSync(cmd === 'node' ? process.execPath : cmd, cmdArgs, { cwd: ROOT, stdio: 'inherit' });
}

function capture(cmd, cmdArgs) {
  try {
    return execFileSync(cmd, cmdArgs, { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

function getChangedFiles() {
  const diffRef = capture('git', ['rev-parse', '--verify', BASE]) ? `${BASE}...HEAD` : 'HEAD~1...HEAD';
  const committed = capture('git', ['diff', '--name-only', diffRef]).split('\n').filter(Boolean);
  const working = capture('git', ['status', '--porcelain', '-uall'])
    .split('\n')
    .filter(Boolean)
    .map((line) => line.slice(3).trim().replace(/^"|"$/g, ''));
  return [...new Set([...committed, ...working])];
}

function checkMigrationOrderAndSnapshot(changed) {
  const newMigrations = changed.filter((f) => /^supabase\/migrations\/\d{14}_.*\.sql$/.test(f));
  if (!newMigrations.length) return;

  const baseList = capture('git', ['ls-tree', '--name-only', BASE, 'supabase/migrations/'])
    .split('\n')
    .map((p) => path.basename(p))
    .filter((n) => /^\d{14}_/.test(n))
    .sort();
  const latestBase = baseList.at(-1) ?? '';
  const latestTs = latestBase.slice(0, 14);

  for (const m of newMigrations) {
    const name = path.basename(m);
    const ts = name.slice(0, 14);
    if (latestTs && ts <= latestTs && !baseList.includes(name)) {
      throw new Error(`Migration ${name} timestamp (${ts}) is not newer than ${BASE} latest (${latestBase}).`);
    }
  }

  if (!changed.includes('supabase/schema.snapshot.txt')) {
    console.warn('WARN: New migration changed without supabase/schema.snapshot.txt. Run `pnpm db:rebuild --skip-api` before merge.');
  }
}

const changed = getChangedFiles();
console.log(`Preflight against ${BASE}: ${changed.length} changed file(s).`);

run('node', ['scripts/audit/check-invariants.mjs'], 'Invariants');

const hasDocs = changed.some((f) => f.endsWith('.md') || f.startsWith('docs/'));
if (hasDocs) {
  run('node', ['scripts/docs/build-index.mjs', '--check'], 'Docs index check');
  run('node', ['scripts/docs/check-size.mjs'], 'Docs size budget');
}

checkMigrationOrderAndSnapshot(changed);

const hasRoutes = changed.some((f) => f.startsWith('artifacts/api-server/src/routes/'));
const hasOpenApi = changed.includes('lib/api-spec/openapi.yaml');
if (hasRoutes && !hasOpenApi) {
  console.log('\nNOTE: API route files changed without lib/api-spec/openapi.yaml; verify contract/codegen if request or response shapes changed.');
}

const hasCode = changed.some((f) => /^(artifacts|lib|scripts)\/.*\.(ts|tsx|js|mjs|cjs)$/.test(f));
if (hasCode && !SKIP_TYPECHECK) {
  run('pnpm', ['run', 'typecheck'], 'Typecheck');
}

const changedUnitTests = changed.filter(
  (f) =>
    (/^artifacts\/store\/src\/.*\.test\.tsx?$/.test(f) ||
      /^artifacts\/api-server\/tests\/(?:unit\/.*\.test\.ts|env-validation\.test\.ts)$/.test(f)) &&
    existsSync(path.join(ROOT, f))
);

if (FULL_TESTS) {
  run('pnpm', ['test:unit'], 'Full offline unit suite');
} else if (changedUnitTests.length) {
  run(
    'pnpm',
    [
      'exec',
      'vitest',
      '--run',
      '--project',
      'store-unit',
      '--project',
      'env-validation',
      '--pool=threads',
      '--maxWorkers=2',
      ...changedUnitTests,
    ],
    `Targeted offline unit tests (${changedUnitTests.length})`
  );
} else {
  console.log('\nNo changed *.test.ts(x) files detected; run `pnpm test:unit` once before final PR merge.');
}

console.log('\nPreflight passed.');
