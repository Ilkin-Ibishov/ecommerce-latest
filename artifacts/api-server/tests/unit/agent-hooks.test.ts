import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * The agent safety hooks in scripts/agent/hooks/ answer two agents: Antigravity (.agents/hooks.json) and Claude
 * Code (.claude/settings.json). Each speaks its own payload and answer shape; a hook that answers in the wrong shape
 * is ignored by that agent, and the guard does nothing. These tests run the scripts as the agents do.
 */
const HOOKS = path.resolve(import.meta.dirname, "../../../../scripts/agent/hooks");

function run(script: string, payload: unknown): string {
  return execFileSync(process.execPath, [path.join(HOOKS, script)], {
    input: JSON.stringify(payload),
    encoding: "utf8",
    timeout: 10_000,
  }).trim();
}

const claude = (command: string) => ({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } });
const agy = (command: string) => ({ toolCall: { name: "run_command", args: { CommandLine: command } } });
const claudeDenied = (command: string) =>
  run("pre-tool-guard.mjs", claude(command)) !== "" &&
  JSON.parse(run("pre-tool-guard.mjs", claude(command))).hookSpecificOutput.permissionDecision === "deny";

describe("pre-tool-guard for Claude Code", () => {
  it.each([
    "git push origin main",
    "git push -u origin HEAD:main",
    "git push origin refs/heads/main",
    "git push --force origin feat/x",
    "cat .env",
    "supabase db push --remote=hitzpsmcgyehhngakalg",
  ])("denies %s with Claude Code's answer shape", (command) => {
    const out = JSON.parse(run("pre-tool-guard.mjs", claude(command)));
    expect(out.hookSpecificOutput.hookEventName).toBe("PreToolUse");
    expect(out.hookSpecificOutput.permissionDecision).toBe("deny");
    expect(out.hookSpecificOutput.permissionDecisionReason).toMatch(/Blocked/);
  });

  it.each([
    "git push origin chore/agent-files-audit",
    "git push -u origin main-fix",
    "git push origin feat/x && git log main",
    "cat .env.test.example",
    "pnpm run typecheck",
  ])("says nothing for %s, so Claude Code goes on", (command) => {
    expect(run("pre-tool-guard.mjs", claude(command))).toBe("");
  });

  it("denies the same commands for both agents", () => {
    expect(claudeDenied("git push origin main")).toBe(true);
    expect(JSON.parse(run("pre-tool-guard.mjs", agy("git push origin main"))).decision).toBe("deny");
  });
});

describe("pre-tool-guard for Antigravity", () => {
  it("answers allow or deny in Antigravity's shape", () => {
    expect(JSON.parse(run("pre-tool-guard.mjs", agy("pnpm test:unit")))).toEqual({ decision: "allow" });
    const denied = JSON.parse(run("pre-tool-guard.mjs", agy("git push -f origin feat/x")));
    expect(denied.decision).toBe("deny");
    expect(denied.reason).toMatch(/force-pushing/);
  });
});

describe("stop-invariants", () => {
  const notARepo = mkdtempSync(path.join(tmpdir(), "stop-hook-"));

  it("lets Claude Code stop when the hook already made it go on once", () => {
    expect(run("stop-invariants.mjs", { hook_event_name: "Stop", stop_hook_active: true, cwd: notARepo })).toBe("{}");
  });

  it("lets Claude Code stop when there is no working tree to check", () => {
    expect(run("stop-invariants.mjs", { hook_event_name: "Stop", stop_hook_active: false, cwd: notARepo })).toBe("{}");
  });

  it("asks each agent to go on, in its own shape, when a check fails on a changed tree", () => {
    const repo = mkdtempSync(path.join(tmpdir(), "stop-hook-repo-"));
    execFileSync("git", ["init", "-q"], { cwd: repo });
    mkdirSync(path.join(repo, "scripts/audit"), { recursive: true });
    writeFileSync(path.join(repo, "scripts/audit/check-invariants.mjs"), "console.error('rule x broken'); process.exit(1);\n");
    const claudeOut = JSON.parse(run("stop-invariants.mjs", { hook_event_name: "Stop", stop_hook_active: false, cwd: repo }));
    expect(claudeOut.decision).toBe("block");
    expect(claudeOut.reason).toMatch(/audit:invariants failed[\s\S]*rule x broken/);
    const agyOut = JSON.parse(run("stop-invariants.mjs", { terminationReason: "NO_TOOL_CALL", cwd: repo }));
    expect(agyOut.decision).toBe("continue");
  });

  it("keeps Antigravity's rule: only a turn that ended without a tool call is checked", () => {
    expect(run("stop-invariants.mjs", { terminationReason: "USER_CANCEL", cwd: notARepo })).toBe("{}");
  });
});
