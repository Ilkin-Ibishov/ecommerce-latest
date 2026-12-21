#!/usr/bin/env node
/**
 * Installs tracked git hooks from scripts/git-hooks/ into .git/hooks/.
 * Resolves the common git dir so it works in the main checkout and worktrees.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC_DIR = path.join(ROOT, 'scripts', 'git-hooks');

const commonDirRaw = execFileSync('git', ['rev-parse', '--git-common-dir'], {
  cwd: ROOT,
  encoding: 'utf8',
}).trim();
const commonDir = path.isAbsolute(commonDirRaw) ? commonDirRaw : path.resolve(ROOT, commonDirRaw);
const hooksDir = path.join(commonDir, 'hooks');

mkdirSync(hooksDir, { recursive: true });

for (const name of readdirSync(SRC_DIR)) {
  const src = path.join(SRC_DIR, name);
  const dst = path.join(hooksDir, name);
  copyFileSync(src, dst);
  try {
    chmodSync(dst, 0o755);
  } catch {
    // Windows ignores POSIX mode bits cleanly.
  }
  console.log(`Installed git hook: ${dst}`);
}
