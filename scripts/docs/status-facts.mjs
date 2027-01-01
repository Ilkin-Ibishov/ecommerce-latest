#!/usr/bin/env node
/**
 * Prints the facts docs/STATUS.md must carry, read from git instead of from memory, so a handoff
 * never starts from a stale SHA or branch list (skill `handoff-close`). Read-only and
 * dependency-free. The CI lines need the `gh` CLI; without it they are skipped with a note.
 */
import { execSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const run = (cmd) => execSync(cmd, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const tryRun = (cmd) => { try { return run(cmd); } catch { return null; } };

tryRun('git fetch --quiet origin main');
const main = run('git log -1 --format="%h %cs %s" origin/main');
console.log(`main: ${main}`);

const heads = run('git ls-remote --heads origin').split('\n').filter(Boolean)
  .map((l) => { const [sha, ref] = l.split('\t'); return `${ref.replace('refs/heads/', '')} ${sha.slice(0, 7)}`; })
  .filter((b) => !b.startsWith('main '));
console.log(`open branches (${heads.length}):`);
for (const b of heads) console.log(`  ${b}`);

const migrations = readdirSync(path.join(ROOT, 'supabase', 'migrations')).filter((f) => f.endsWith('.sql')).sort();
console.log(`newest migration: ${migrations.at(-1) ?? 'none'}`);

const sha = run('git rev-parse origin/main');
const ci = tryRun(`gh api "repos/{owner}/{repo}/actions/runs?head_sha=${sha}&event=push&per_page=20" --jq '.workflow_runs[] | "\\(.name): \\(.conclusion // .status) (run \\(.id))"'`);
console.log(ci === null ? 'CI on main: gh not available, check the Actions tab' : `CI on main:\n${ci ? ci.split('\n').map((l) => `  ${l}`).join('\n') : '  no push runs found'}`);
