#!/usr/bin/env node
/**
 * The three checks AGENTS.md asks for before work is called done (typecheck, offline unit tests, invariants),
 * through run-quiet.mjs: one line each when green, the failure part when red, full logs in `.agent-runs/`.
 * Runs all three even when one fails, so one run shows every red check.
 *
 * Usage: pnpm run verify
 */
import { runQuiet } from './run-quiet.mjs';

const results = [
  runQuiet('typecheck', 'pnpm', ['run', 'typecheck']),
  runQuiet('test-unit', 'pnpm', ['test:unit']),
  runQuiet('invariants', 'node', ['scripts/audit/check-invariants.mjs']),
];
process.exit(results.every(Boolean) ? 0 : 1);
