#!/usr/bin/env node
/**
 * Runs a command with its full output going to `.agent-runs/<name>.log` and prints only what an agent needs:
 * one line when it passes, the failure part (capped) when it fails. The unit suite prints ~43 KB on a green run
 * (one line per file), which an agent otherwise pays for in tokens on every run. CI and humans keep the normal
 * commands; this is the agents' path (`pnpm run verify`, `pnpm run preflight`).
 *
 * Usage:
 *   node scripts/agent/run-quiet.mjs <name> <command> [args...]
 *   import { runQuiet } from './run-quiet.mjs'   // returns true/false, never throws on a failed command
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FAIL_LINES = 120;
const TAIL_LINES = 40;

// Logs stay plain text: pino colours its output even with NO_COLOR set.
const stripAnsi = (s) => s.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');

/** Lines worth printing on success: vitest's summary, or the command's last non-empty line. */
function successSummary(lines) {
  const vitest = lines.filter((l) => /^\s*(Test Files|Tests|Errors)\s/.test(l)).map((l) => l.trim());
  if (vitest.length) return vitest.join(' | ');
  return lines.filter((l) => l.trim()).at(-1)?.trim() ?? '';
}

/** On failure: vitest's "Failed Tests" block, else invariant FAIL rows and details, else the tail. */
function failureExcerpt(lines) {
  const failedAt = lines.findIndex((l) => /Failed Tests \d+|Unhandled Errors?/.test(l));
  if (failedAt > -1) {
    const block = lines.slice(failedAt, failedAt + FAIL_LINES);
    const more = lines.length - failedAt - block.length;
    return [...block, ...(more > 0 ? [`... (more in the log)`] : []), successSummary(lines)];
  }
  const invariantFail = lines.findIndex((l) => /^FAIL\s/.test(l));
  if (invariantFail > -1) {
    const rows = lines.filter((l) => /^FAIL\s/.test(l));
    const detailsAt = lines.findIndex((l) => l.startsWith('New violations'));
    const details = detailsAt > -1 ? lines.slice(detailsAt, detailsAt + FAIL_LINES) : [];
    return [...rows, '', ...details];
  }
  return lines.slice(-TAIL_LINES);
}

export function runQuiet(name, cmd, args = []) {
  const logDir = path.join(ROOT, '.agent-runs');
  mkdirSync(logDir, { recursive: true });
  const logFile = path.join(logDir, `${name}.log`);
  const started = Date.now();
  const isWin = process.platform === 'win32';
  const res = spawnSync(isWin && cmd !== 'node' ? 'cmd.exe' : cmd === 'node' ? process.execPath : cmd,
    isWin && cmd !== 'node' ? ['/d', '/s', '/c', cmd, ...args] : args, {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
    });
  const raw = stripAnsi(`${res.stdout ?? ''}${res.stderr ?? ''}${res.error ? `\n${res.error.message}` : ''}`);
  writeFileSync(logFile, raw);
  const secs = Math.round((Date.now() - started) / 1000);
  const rel = path.relative(ROOT, logFile).replaceAll('\\', '/');
  const lines = raw.split(/\r?\n/);
  if (res.status === 0) {
    console.log(`ok    ${name} (${secs}s) ${successSummary(lines)}`);
    return true;
  }
  console.log(`FAIL  ${name} (${secs}s, exit ${res.status ?? res.signal}). Full log: ${rel}`);
  console.log(failureExcerpt(lines).join('\n'));
  return false;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [name, cmd, ...args] = process.argv.slice(2);
  if (!name || !cmd) {
    console.error('usage: node scripts/agent/run-quiet.mjs <name> <command> [args...]');
    process.exit(2);
  }
  process.exit(runQuiet(name, cmd, args) ? 0 : 1);
}
