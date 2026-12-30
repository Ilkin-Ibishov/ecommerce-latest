#!/usr/bin/env node
/**
 * PreToolUse hook for shell commands, shared by two agents:
 * - Antigravity (`.agents/hooks.json`, tool `run_command`): payload `toolCall.args`, answer `{ decision, reason }`.
 * - Claude Code (`.claude/settings.json`, tool `Bash`): payload `tool_input.command`, answer
 *   `hookSpecificOutput.permissionDecision`; no output means "no objection".
 * Blocks high-risk operations prohibited by AGENTS.md / docs/archive/agy-builder.md. Always exits 0.
 */
import { readFileSync } from 'node:fs';

function readStdin() {
  try {
    return JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return null;
  }
}

const payload = readStdin();
const isClaudeCode = typeof payload?.hook_event_name === 'string' || payload?.tool_input !== undefined;

function allow() {
  if (!isClaudeCode) process.stdout.write(JSON.stringify({ decision: 'allow' }) + '\n');
}

function deny(reason) {
  const out = isClaudeCode
    ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }
    : { decision: 'deny', reason };
  process.stdout.write(JSON.stringify(out) + '\n');
}

const cmd =
  payload?.tool_input?.command ?? payload?.toolCall?.args?.CommandLine ?? payload?.toolCall?.args?.command ?? '';

if (!cmd || typeof cmd !== 'string') {
  allow();
  process.exit(0);
}

const BLOCKED_RULES = [
  {
    pattern: /\bagy\s+mcp\s+list\b/i,
    reason: 'Blocked by repo policy (docs/archive/agy-builder.md): `agy mcp list` prints plain-text API keys.',
  },
  {
    pattern: /\bgit\s+push\b[^\n]*(\s--force(\s|$)|\s-f(\s|$)|\s--force-with-lease(\s|$))/i,
    reason: 'Blocked by repo policy: force-pushing is prohibited without explicit owner approval.',
  },
  {
    // `git push origin main`, `git push -u origin HEAD:main`, `refs/heads/main`; not a branch like `main-fix`.
    pattern: /\bgit\s+push\b[^\n;&|]*\s(?:\S+:)?(?:refs\/heads\/)?main(?=\s|$|;|&|\|)/i,
    reason: 'Blocked by AGENTS.md: never push directly to `main`; open a PR from a branch.',
  },
  {
    pattern: /\bsupabase\b[^\n]*hitzpsmcgyehhngakalg/i,
    reason: 'Blocked by AGENTS.md: never target the production Supabase project (`hitzpsmcgyehhngakalg`) from an agent shell.',
  },
  {
    pattern: /(?:^|[;&|\s])(cat|type|head|tail|more|less|Get-Content|gc)\s+[^\n]*\.env(?!\.(?:example|test\.example)\b)(?:\.|\s|$)/i,
    reason: 'Blocked by AGENTS.md: never read `.env` files or secrets directly.',
  },
];

for (const rule of BLOCKED_RULES) {
  if (rule.pattern.test(cmd)) {
    deny(rule.reason);
    process.exit(0);
  }
}

allow();
