import { rel, isSql } from './_shared.mjs';

const TARGET_RPCS = new Set([
  'get_dashboard_summary',
  'get_store_metrics_orders',
  'get_loss_report',
  'get_dead_stock_signals',
  'get_low_stock_signals',
  'get_margin_report',
  'get_reorder_suggestions',
  'admin_reorder_brands',
]);

const ALLOWED_SEARCH_PATHS = new Set(['', 'public', 'public,extensions,pg_temp']);
const BASELINE_TS = '20261130061537';

function migrationTimestamp(r) {
  return /^supabase\/migrations\/(\d{14})/.exec(r)?.[1] ?? '';
}

function normalizeSearchPath(raw) {
  return raw.toLowerCase().replace(/['"\s]/g, '');
}

/**
 * Strips `--` line comments and nested-safe `/* ... *\/` block comments while preserving
 * single-quoted string literals (and still stripping comments inside dollar-quoted bodies).
 */
function stripSqlComments(sql) {
  let out = '';
  let i = 0;
  let inSingle = false;
  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (inSingle) {
      out += ch;
      if (ch === "'" && next === "'") {
        out += next;
        i += 2;
        continue;
      }
      if (ch === "'") inSingle = false;
      i += 1;
      continue;
    }
    if (ch === '-' && next === '-') {
      while (i < sql.length && sql[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i += 1;
      i += 2;
      out += ' ';
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      out += ch;
      i += 1;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

const FN_NAME = '(?:(?:"?public"?\\.)?"?(\\w+)"?)';
const CREATE_FN_RE = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+${FN_NAME}\\s*\\([\\s\\S]*?\\)\\s*RETURNS\\s+([\\s\\S]*?)\\bAS\\s+(?:\\$(\\w*)\\$([\\s\\S]*?)\\$\\3\\$|'((?:''|[^'])*)'|(BEGIN\\s+ATOMIC))`, 'gi');
const ALTER_FN_RE = new RegExp(`ALTER\\s+FUNCTION\\s+${FN_NAME}\\s*\\([\\s\\S]*?\\)\\s*(SET\\s+search_path\\s*(?:=|TO)\\s*([^;]+)|RESET\\s+search_path)\\s*;`, 'gi');
const DROP_FN_RE = new RegExp(`DROP\\s+FUNCTION\\s+(?:IF\\s+EXISTS\\s+)?${FN_NAME}\\s*(?:\\([\\s\\S]*?\\))?\\s*;`, 'gi');

function extractSearchPath(header) {
  const m = /\bSET\s+search_path\s*(?:=|TO)\s*([^\r\n;]+)/i.exec(header);
  return m ? normalizeSearchPath(m[1]) : null;
}

export default {
  id: 'report-rpcs-store-filter',
  why: 'Report RPCs and admin_reorder_brands must filter explicitly by current_store_id(), never fall back to default_store_id(), and keep an allowlisted SET search_path. Per-CTE/per-table coverage is enforced by pgTAP tests and review.',
  run: (files) => {
    const migs = files
      .filter(({ file }) => isSql(file) && migrationTimestamp(rel(file)) > BASELINE_TS)
      .sort((a, b) => rel(a.file).localeCompare(rel(b.file)));

    const latest = new Map();
    const hits = [];

    for (const { file, text } of migs) {
      const r = rel(file);
      const clean = stripSqlComments(text);
      const events = [];
      for (const m of clean.matchAll(CREATE_FN_RE)) events.push({ at: m.index, kind: 'create', m });
      for (const m of clean.matchAll(ALTER_FN_RE)) events.push({ at: m.index, kind: 'alter', m });
      for (const m of clean.matchAll(DROP_FN_RE)) events.push({ at: m.index, kind: 'drop', m });
      events.sort((a, b) => a.at - b.at);

      for (const e of events) {
        const name = e.m[1].toLowerCase();
        if (!TARGET_RPCS.has(name)) continue;
        if (e.kind === 'create') {
          const [, , header, , dollarBody, singleBody, atomicBody] = e.m;
          if (atomicBody !== undefined || singleBody !== undefined) {
            hits.push({ file: r, line: 0, text: `${name} uses unsupported body syntax; use dollar-quoted AS $$ ... $$ so this rule can inspect it` });
            continue;
          }
          latest.set(name, { file: r, body: dollarBody ?? '', searchPath: extractSearchPath(header) });
        } else if (e.kind === 'alter') {
          const entry = latest.get(name);
          if (!entry) continue;
          const clause = e.m[2];
          entry.file = r;
          entry.searchPath = /^RESET/i.test(clause) ? null : normalizeSearchPath(e.m[3] ?? '');
        } else if (e.kind === 'drop') {
          latest.delete(name);
        }
      }
    }

    for (const name of TARGET_RPCS) {
      const entry = latest.get(name);
      if (!entry) continue;
      if (!/\bcurrent_store_id\s*\(\s*\)/i.test(entry.body)) {
        hits.push({ file: entry.file, line: 0, text: `${name} body must filter explicitly by current_store_id()` });
      }
      if (/\bdefault_store_id\s*\(\s*\)/i.test(entry.body)) {
        hits.push({ file: entry.file, line: 0, text: `${name} must not fall back to default_store_id()` });
      }
      if (entry.searchPath === null || !ALLOWED_SEARCH_PATHS.has(entry.searchPath)) {
        hits.push({
          file: entry.file,
          line: 0,
          text: `${name} must explicitly set search_path to an allowlisted value (got: ${entry.searchPath === null ? 'missing/reset' : entry.searchPath})`,
        });
      }
    }
    return hits;
  },
};
