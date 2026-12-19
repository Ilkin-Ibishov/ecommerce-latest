import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import messages from "@/lib/i18n/messages";
import { ACTION_LABEL_KEYS, KNOWN_AUDIT_ACTIONS } from "@/components/admin/audit-action-labels";

// Store-level audit actions the API writes (writeAudit, runCashRpc, runAction, answer). Platform and billing code
// writes to the control-plane log, which has its own page, so those folders are skipped.
const API_SRC = resolve(__dirname, "../../../api-server/src");
const SKIP = [join(API_SRC, "lib", "platform"), join(API_SRC, "lib", "billing"), join(API_SRC, "middlewares")];

// Actions built as `prefix_${kind}`: the kinds come from the request schema enums (RecordCashMovementBody, ...).
const TEMPLATE_ACTIONS: Record<string, string[]> = {
  "cash_": ["top_up", "owner_take_out", "deposit_refund"],
  "bank_": ["transfer_in", "transfer_out"],
  "counter_debt_": ["repayment", "write_off"],
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (SKIP.includes(path)) return [];
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return path.endsWith(".ts") ? [path] : [];
  });
}

function collectApiActions(): { actions: Set<string>; unknownTemplates: string[] } {
  const actions = new Set<string>();
  const unknownTemplates: string[] = [];
  const addExpression = (expr: string) => {
    for (const m of expr.matchAll(/"([a-z][a-z0-9_]*)"/g)) actions.add(m[1]!);
    for (const m of expr.matchAll(/`([a-z_]+)\$\{/g)) {
      const kinds = TEMPLATE_ACTIONS[m[1]!];
      if (!kinds) unknownTemplates.push(m[1]!);
      else kinds.forEach((k) => actions.add(m[1]! + k));
    }
  };
  for (const file of sourceFiles(API_SRC)) {
    const text = readFileSync(file, "utf8");
    if (!text.includes("writeAudit") && !text.includes("runCashRpc") && !text.includes("runAction") && !text.includes("answer(")) continue;
    for (const m of text.matchAll(/\baction:\s*([^,}\n]+)/g)) addExpression(m[1]!);
    for (const m of text.matchAll(/\banswer\(req, res, result, ([^,]+),/g)) addExpression(m[1]!);
    for (const m of text.matchAll(/\brunAction\(req, res, "[a-z_]+",[^;]*?("[a-z_]+")\s*\);/g)) addExpression(m[1]!);
  }
  return { actions, unknownTemplates };
}

describe("audit log action labels", () => {
  const { actions, unknownTemplates } = collectApiActions();

  it("finds the actions in the API source", () => {
    expect(actions.size).toBeGreaterThan(80);
    expect(actions).toContain("create_manual_order");
    expect(actions).toContain("record_cash_count");
    expect(actions).toContain("bank_transfer_in");
  });

  it("knows every template-built action kind", () => {
    expect(unknownTemplates).toEqual([]);
  });

  it("has a key, a filter entry and an az, en and ru label for every action the API writes", () => {
    const missing: string[] = [];
    for (const action of [...actions].sort()) {
      const key = ACTION_LABEL_KEYS[action];
      if (!key || !KNOWN_AUDIT_ACTIONS.includes(action)) { missing.push(`${action}: no key or filter entry`); continue; }
      const path = key.split(".");
      for (const [locale, dict] of Object.entries(messages)) {
        let cur: unknown = dict;
        for (const p of path) cur = (cur as Record<string, unknown> | undefined)?.[p];
        if (typeof cur !== "string" || cur === "") missing.push(`${action}: no ${locale} label`);
      }
    }
    expect(missing).toEqual([]);
  });
});
