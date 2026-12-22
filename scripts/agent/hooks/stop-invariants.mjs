#!/usr/bin/env node
/**
 * Stop hook, shared by two agents:
 * - Antigravity (`.agents/hooks.json`): runs when `terminationReason` is `NO_TOOL_CALL`; asks to go on with
 *   `{ decision: 'continue', reason }`.
 * - Claude Code (`.claude/settings.json`): payload has `hook_event_name: 'Stop'`; asks to go on with
 *   `{ decision: 'block', reason }`, and never when `stop_hook_active` (it already went on once for this hook).
 * When the turn ends with working-tree changes, runs the fast (<2s) dependency-free invariant and docs checks so
 * violations are caught before handoff. Fails open on unexpected errors.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function readStdin() {
  try {
    return JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return null;
  }
}

function allowStop() {
  process.stdout.write('{}\n');
}

const payload = readStdin();
const isClaudeCode = typeof payload?.hook_event_name === 'string';
const skip = isClaudeCode
  ? payload.stop_hook_active === true
  : !payload || payload.continuationActive || payload.fullyIdle === false || payload.terminationReason !== 'NO_TOOL_CALL';
if (skip) {
  allowStop();
  process.exit(0);
}

const cwd = payload.cwd && typeof payload.cwd === 'string' ? payload.cwd : ROOT;

let status = '';
try {
  status = execFileSync('git', ['status', '--porcelain'], { cwd, encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
} catch {
  allowStop();
  process.exit(0);
}

if (!status) {
  allowStop();
  process.exit(0);
}

const failures = [];

function runCheck(scriptRel, scriptArgs, label) {
  const scriptPath = path.join(cwd, scriptRel);
  if (!existsSync(scriptPath)) return;
  try {
    execFileSync(process.execPath, [scriptPath, ...scriptArgs], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 12000,
    });
  } catch (err) {
    if (err?.killed || err?.code === 'ETIMEDOUT') return;
    const out = `${err.stdout ?? ''}\n${err.stderr ?? ''}`.trim() || String(err?.message ?? 'unknown error');
    const tail = out.split('\n').slice(-20).join('\n');
    failures.push(`${label} failed:\n${tail}`);
  }
}

runCheck('scripts/audit/check-invariants.mjs', [], 'audit:invariants');

const hasMarkdownChange = status.split('\n').some((line) => line.trim().endsWith('.md'));
if (hasMarkdownChange) {
  runCheck('scripts/docs/check-size.mjs', [], 'docs:size');
  runCheck('scripts/docs/build-index.mjs', ['--check'], 'docs:index:check');
}

if (failures.length > 0) {
  process.stdout.write(
    JSON.stringify({
      decision: isClaudeCode ? 'block' : 'continue',
      reason: `Fix these fast check failures before finishing:\n\n${failures.join('\n\n')}`,
    }) + '\n',
  );
  process.exit(0);
}

allowStop();
