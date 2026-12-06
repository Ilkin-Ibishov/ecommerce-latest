#!/usr/bin/env node
/**
 * Architectural invariant checks.
 *
 * Prose invariants get violated silently; these do not. Every finding an audit produces that can
 * be expressed mechanically should end up here, so the same defect never needs a human eye twice.
 *
 * Usage:
 *   node scripts/audit/check-invariants.mjs                 # fail on NEW violations only
 *   node scripts/audit/check-invariants.mjs --strict        # fail if any violation remains
 *   node scripts/audit/check-invariants.mjs --update-baseline
 *
 * The baseline records violations that already existed when a check was introduced, so a check can
 * be adopted before the debt behind it is paid. A phase that claims to fix one must shrink it.
 */
import { readFile, writeFile, readdir, stat } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// --root <dir> scans another tree (used by the fixture test); the baseline stays this repo's.
const rootArg = process.argv.indexOf('--root');
const ROOT = rootArg > -1 ? path.resolve(process.argv[rootArg + 1]) : SCRIPT_ROOT;
const BASELINE = path.join(SCRIPT_ROOT, 'scripts', 'audit', 'baseline.json');

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', '.next', 'coverage',
  '.migration-backup', '.turbo', 'playwright-report', 'test-results',
  '.claude', '.agent-runs',
]);

const args = process.argv.slice(2);
const STRICT = args.includes('--strict');
const UPDATE = args.includes('--update-baseline');

async function walk(dir, out = []) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (e.name.startsWith('.') && e.name !== '.github') {
      if (SKIP_DIRS.has(e.name)) continue;
    }
    if (SKIP_DIRS.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) await walk(full, out);
    else out.push(full);
  }
  return out;
}

// The SQL archived when the schema was squashed keeps its original path here, so every check still
// reads it, in the same order, and baseline.json entries still match.
const rel = (f) => path.relative(ROOT, f).split(path.sep).join('/')
  .replace(/^supabase\/archive\/pre-baseline\/(migrations\/|schema\.sql$)/, 'supabase/$1');
// The Supabase CLI writes "public"."name" and "anon", which the checks' patterns do not match, so
// generated SQL would pass unread. Unquote schema-qualified names and roles. Policy names keep their
// quotes, and no line moves.
// Replace each block comment with one space when it is on one line and contains no quote (' or ")
// and no semicolon (;). This limit keeps a string such as 'image/*' from hiding code after it.
const readableSql = (text) => text
  .replace(/\/\*[^\r\n'";]*?\*\//g, ' ')
  .replace(/"(\w+)"\."(\w+)"/g, '$1.$2')
  .replace(/"(anon|authenticated|service_role|postgres)"/g, '$1');
const isCode = (f) => /\.(ts|tsx|js|mjs|cjs)$/.test(f);
const isSql = (f) => /\.sql$/.test(f);
// Migrations from M1 on (20261104...), whatever their exact timestamp.
const isPostM1Migration = (r) => (/^supabase\/migrations\/(\d{14})/.exec(r)?.[1] ?? '') >= '20261104000000';

/* ------------------------------------------------------------------ checks */

/**
 * Files permitted to change a quantity directly. Everything else must go through them.
 * Keep this list SHORT — it is the blast radius of the ledger invariant.
 */
const LEDGER_ALLOWLIST = [
  /^artifacts\/api-server\/src\/lib\/inventory\//,
  /^supabase\/migrations\/\d+_.*(ledger|stock_movement)/,
  /^scripts\/audit\//,
];

const checks = [
  {
    id: 'ledger-only-stock-writes',
    why: 'Every quantity change must produce a movement row. A direct write bypasses the ledger.',
    run: (files) => {
      const pat = /(\.update\(\s*\{[^}]*\bstock\b)|(\bset\s+stock\s*=)|(\bstock\s*:\s*\w+\s*,?\s*\}\s*\)\s*\.eq\()/i;
      const hits = [];
      for (const { file, text } of files) {
        if (!isCode(file) && !isSql(file)) continue;
        const r = rel(file);
        if (LEDGER_ALLOWLIST.some((re) => re.test(r))) continue;
        text.split('\n').forEach((line, i) => {
          if (pat.test(line)) hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
        });
      }
      return hits;
    },
  },
  {
    id: 'rls-on-new-tables',
    why: 'A table without RLS leaks across tenants in a multi-tenant product.',
    run: (files) => {
      const hits = [];
      for (const { file, text } of files) {
        if (!isSql(file)) continue;
        const lower = text.toLowerCase();
        const created = [...lower.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?([\w."]+)/g)]
          .map((m) => m[1].replace(/"/g, '').split('.').pop());
        if (!created.length) continue;
        for (const t of created) {
          const re = new RegExp(`alter\\s+table\\s+[\\w."]*${t}[\\w."]*\\s+enable\\s+row\\s+level\\s+security`);
          if (!re.test(lower)) hits.push({ file: rel(file), line: 0, text: `table "${t}" created without RLS in this file` });
        }
      }
      return hits;
    },
  },
];

checks.push(
  {
    id: 'no-silent-skips-in-migrations',
    why: 'The chain always starts from empty and the history records what has run, so a skip can only hide a conflict. Postgres reports one only as a notice, and the CLI does not print it. A skipped policy is the likely cause of the weaker receipt policy (main notes, part 3).',
    run: (files) => {
      const isTargetMigration = (r) => {
        if (r.startsWith('supabase/control-plane/supabase/migrations/') && r.endsWith('.sql')) return true;
        const ts = /^supabase\/migrations\/(\d{14})/.exec(r)?.[1];
        return Boolean(ts && ts >= '20261130061537');
      };
      const ddlPat = /\b(?:(?:create|alter)\s+(?:\w+\s+){1,4}|(?:add|drop)\s+(?:\w+\s+){0,4})if\s+(?:not\s+)?exists\b/gi;
      const catPat = /\bif\s+(?:(?:not\s+)?exists\s*)?\(\s*select\b((?:(?!\bselect\b|\bthen\b)[^;])+?)\bfrom\s+([^\s,;()]+)/gi;
      const toRegPat = /\b(?:if|elsif|elseif)\b(?:(?!\bthen\b|;)[\s\S])*?\bto_reg\w+\s*\(/gi;
      const stripComments = (sql) => {
        let out = '';
        let i = 0;
        while (i < sql.length) {
          const ch = sql[i];
          if (ch === "'") {
            out += ch;
            i++;
            while (i < sql.length) {
              out += sql[i];
              if (sql[i] === "'") {
                if (sql[i + 1] === "'") { out += sql[i + 1]; i += 2; continue; }
                i++;
                break;
              }
              i++;
            }
          } else if (ch === '"') {
            out += ch;
            i++;
            while (i < sql.length) {
              out += sql[i];
              if (sql[i] === '"') {
                if (sql[i + 1] === '"') { out += sql[i + 1]; i += 2; continue; }
                i++;
                break;
              }
              i++;
            }
          } else if (ch === '-' && sql[i + 1] === '-') {
            out += '  ';
            i += 2;
            while (i < sql.length && sql[i] !== '\n') {
              out += sql[i] === '\r' ? '\r' : ' ';
              i++;
            }
          } else if (ch === '/' && sql[i + 1] === '*') {
            let depth = 1;
            out += '  ';
            i += 2;
            while (i < sql.length && depth > 0) {
              if (sql[i] === '/' && sql[i + 1] === '*') {
                depth++;
                out += '  ';
                i += 2;
              } else if (sql[i] === '*' && sql[i + 1] === '/') {
                depth--;
                out += '  ';
                i += 2;
              } else {
                out += sql[i] === '\n' || sql[i] === '\r' ? sql[i] : ' ';
                i++;
              }
            }
          } else {
            out += ch;
            i++;
          }
        }
        return out;
      };
      const findExceptionDuplicates = (sql) => {
        const indices = [];
        const tokRe = /'(?:''|[^'])*'|"(?:""|[^"])*"|\b[a-z_][a-z0-9_]*\b|[;()]/gi;
        const tokens = [];
        for (const m of sql.matchAll(tokRe)) tokens.push({ val: m[0].toLowerCase(), idx: m.index });
        for (let i = 0; i < tokens.length; i++) {
          if (tokens[i].val !== 'exception') continue;
          if (i > 0 && tokens[i - 1].val === 'raise') continue;
          if (tokens[i + 1]?.val !== 'when') continue;
          let depth = 0;
          for (let j = i + 1; j < tokens.length; j++) {
            const t = tokens[j].val;
            if ((t === 'begin' || t === 'case') && (j === 0 || tokens[j - 1].val !== 'end')) depth++;
            else if (t === 'end') {
              const next = tokens[j + 1]?.val;
              if (next === 'if' || next === 'loop') { j++; continue; }
              if (depth === 0) break;
              depth--;
              if (next === 'case') j++;
            } else if (depth === 0 && t === 'when') {
              for (let k = j + 1; k < tokens.length && tokens[k].val !== 'then'; k++) {
                if (/^duplicate_\w+$/.test(tokens[k].val)) { indices.push(tokens[k].idx); break; }
              }
            }
          }
        }
        return indices;
      };
      const hits = [];
      for (const { file, text } of files) {
        const r = rel(file);
        if (!isTargetMigration(r)) continue;
        // Read raw SQL before readableSql strips single-line /*...*/ naively and breaks nested block comments.
        const raw = existsSync(file) ? readFileSync(file, 'utf8') : text;
        const stripped = stripComments(raw);
        const lines = raw.split('\n');
        const fileHits = [];
        const pushAt = (idx) => {
          const lineNum = stripped.slice(0, idx).split('\n').length;
          fileHits.push({ file: r, line: lineNum, text: lines[lineNum - 1].trim().slice(0, 140) });
        };
        for (const m of stripped.matchAll(ddlPat)) pushAt(m.index);
        for (const m of stripped.matchAll(catPat)) {
          const table = m[2].replace(/"/g, '');
          if (/^(?:pg_|pg_catalog\.|information_schema\.)/i.test(table)) pushAt(m.index);
        }
        for (const m of stripped.matchAll(toRegPat)) pushAt(m.index);
        for (const idx of findExceptionDuplicates(stripped)) pushAt(idx);
        fileHits.sort((a, b) => a.line - b.line);
        hits.push(...fileHits);
      }
      return hits;
    },
  },
  {
    id: 'no-has-variants-flag',
    why: 'Every product has variants; some have one. A flag reintroduces the branch it removes.',
    run: (files) => {
      const hits = [];
      for (const { file, text } of files) {
        if (!isCode(file) && !isSql(file)) continue;
        text.split('\n').forEach((line, i) => {
          if (/\bhas_?[Vv]ariants\b/.test(line))
            hits.push({ file: rel(file), line: i + 1, text: line.trim().slice(0, 140) });
        });
      }
      return hits;
    },
  },
  {
    id: 'no-customer-industry-naming',
    why: 'A schema named after the first customer cannot be sold to the second.',
    run: (files) => {
      const banned = /\b(gift|hediyy[eə]|giftbox|flower|pharmac|restaurant)\w*/i;
      const hits = [];
      for (const { file, text } of files) {
        if (!isSql(file)) continue;
        text.split('\n').forEach((line, i) => {
          if (/^\s*(create\s+(table|type)|alter\s+table\s+\S+\s+add\s+column)/i.test(line) && banned.test(line))
            hits.push({ file: rel(file), line: i + 1, text: line.trim().slice(0, 140) });
        });
      }
      return hits;
    },
  },
  {
    id: 'reservations-are-not-movements',
    why: 'A reservation does not change what is physically present; writing it to the ledger corrupts the sum.',
    run: (files) => {
      const hits = [];
      for (const { file, text } of files) {
        const r = rel(file);
        if (!/reserv/i.test(r)) continue;
        if (!isCode(file) && !isSql(file)) continue;
        text.split('\n').forEach((line, i) => {
          if (/insert\s+into\s+[\w."]*stock_movements|from\(['"]stock_movements['"]\)\s*\.insert/i.test(line))
            hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
        });
      }
      return hits;
    },
  },
  {
    id: 'on-hand-repair-setting-isolation',
    why: 'inventory.allow_on_hand_repair bypasses the on_hand guard and must be set only in the repair migration.',
    run: (files) => {
      const ALLOWED = new Set([
        'supabase/migrations/20261104110000_m2a_functions_triggers.sql',
        'supabase/migrations/20261130061537_remote_schema.sql', // the squashed baseline holds the same function
        'supabase/migrations/20261130070100_restore_on_hand_repair_guard.sql', // the guard reads the setting
        'scripts/audit/check-invariants.mjs',
      ]);
      const pat = /inventory\.allow_on_hand_repair/;
      const hits = [];
      for (const { file, text } of files) {
        if (!isCode(file) && !isSql(file)) continue;
        const r = rel(file);
        if (ALLOWED.has(r)) continue;
        text.split('\n').forEach((line, i) => {
          if (pat.test(line)) {
            hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
          }
        });
      }
      return hits;
    },
  },
  {
    id: 'no-direct-variant-costs-writes',
    why: 'variant_costs is a cache and opening carrier managed by the inventory cost module, not arbitrary code.',
    run: (files) => {
      const ALLOWED = [
        /^artifacts\/api-server\/src\/lib\/inventory\//,
        /^artifacts\/api-server\/src\/routes\/inventory\.ts$/,
        /^artifacts\/api-server\/src\/routes\/admin\/inventory\.ts$/,
        /^artifacts\/api-server\/src\/routes\/admin\/products\.ts$/,
        /^artifacts\/api-server\/src\/routes\/admin\/receipts\.ts$/,
        /^supabase\/migrations\//,
        /^scripts\/audit\//,
      ];
      const pat = /(from\(['"]variant_costs['"]\)\s*\.(insert|update|upsert|delete))|(insert\s+into\s+[\w."]*variant_costs|update\s+[\w."]*variant_costs)/i;
      const hits = [];
      for (const { file, text } of files) {
        if (!isCode(file) && !isSql(file)) continue;
        const r = rel(file);
        if (ALLOWED.some((re) => re.test(r))) continue;
        if (/\.test\.(ts|js|mjs|sql)$/.test(r) || /\/__tests__\//.test(r)) continue;
        text.split('\n').forEach((line, i) => {
          if (pat.test(line)) {
            hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
          }
        });
      }
      return hits;
    },
  },
  {
    id: 'no-cost-column-on-staff-tables',
    why: 'Staff tokens query PostgREST directly where RLS governs rows, not columns. Staff-accessible tables must not have cost columns.',
    run: (files) => {
      const STAFF_TABLES = new Set([
        'stock_movements',
        'goods_receipts',
        'goods_receipt_lines',
        'stocktakes',
        'stocktake_lines',
        'suppliers',
        'products',
        'product_variants',
        'orders',
        'order_items',
        'cart_items',
        'users',
        'counter_sales',
        'counter_sale_lines',
        'bundles',
        'bundle_lines',
      ]);
      const costColPat = /\b(unit_cost|cost_price|total_cost|additional_costs|cogs|supplier_price)\b/i;
      const hits = [];
      for (const { file, text } of files) {
        if (!isSql(file)) continue;
        const r = rel(file);
        // Only inspect current schema.sql and migrations starting from M2a
        if (!isPostM1Migration(r) && r !== 'supabase/schema.sql') continue;

        text.split('\n').forEach((line, i) => {
          if (/^\s*--/.test(line)) return;
          if (/\bdrop\s+column\b/i.test(line)) return;
          for (const tbl of STAFF_TABLES) {
            const tableRe = new RegExp(`\\b${tbl}\\b`, 'i');
            if (tableRe.test(line) && costColPat.test(line)) {
              hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
            }
          }
        });
      }
      return hits;
    },
  },
  {
    id: 'no-private-columns-on-anon-grants',
    why: 'No view or table granted to anon may expose columns matching /reserved|deficit|cost|margin/i.',
    run: (files) => {
      const hits = [];
      const forbiddenColPat = /\b(reserved|deficit|cost|margin)\w*\b/i;

      for (const { file, text } of files) {
        if (!isSql(file)) continue;
        const r = rel(file);
        if (!/^supabase\/migrations\//.test(r) && r !== 'supabase/schema.sql') continue;

        // Find objects granted to anon
        const grantRe = /GRANT\s+SELECT\s+ON\s+(?:TABLE\s+)?(?:public\.)?([\w.]+)\s+TO\s+[^;]*\banon\b/gi;
        let match;
        const grantedObjects = new Set();
        while ((match = grantRe.exec(text)) !== null) {
          const objName = match[1].split('.').pop();
          grantedObjects.add(objName);
        }

        for (const obj of grantedObjects) {
          // Find CREATE VIEW definition
          const viewRe = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?VIEW\\s+(?:public\\.)?${obj}\\b[\\s\\S]*?AS\\s*SELECT([\\s\\S]*?)(?:FROM|;)`, 'i');
          const vMatch = text.match(viewRe);
          if (vMatch) {
            const selectBody = vMatch[1];
            selectBody.split('\n').forEach((line, i) => {
              if (/^\s*--/.test(line)) return;
              if (forbiddenColPat.test(line)) {
                hits.push({
                  file: r,
                  line: i + 1,
                  text: `View "${obj}" granted to anon exposes forbidden column: ${line.trim()}`,
                });
              }
            });
          }

          // Find CREATE TABLE definition
          const tableRe = new RegExp(`CREATE\\s+TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?(?:public\\.)?${obj}\\b[\\s\\S]*?\\(([\\s\\S]*?)\\);`, 'i');
          const tMatch = text.match(tableRe);
          if (tMatch) {
            const tableBody = tMatch[1];
            tableBody.split('\n').forEach((line, i) => {
              if (/^\s*--/.test(line)) return;
              if (forbiddenColPat.test(line)) {
                hits.push({
                  file: r,
                  line: i + 1,
                  text: `Table "${obj}" granted to anon exposes forbidden column: ${line.trim()}`,
                });
              }
            });
          }
        }
      }
      return hits;
    },
  },
  {
    id: 'no-expected-quantity-on-staff-endpoints',
    why: 'Staff endpoints and staff-facing tables must never expose snapshot or expected quantities, preserving blind counting.',
    run: (files) => {
      const hits = [];
      const forbiddenPropPat = /\b(snapshot_on_hand|expected_quantity)\b/i;

      for (const { file, text } of files) {
        const r = rel(file);

        // 1. Check migrations/schema: stocktakes and stocktake_lines tables must not contain snapshot or expected_quantity
        if (isSql(file)) {
          if (!isPostM1Migration(r) && r !== 'supabase/schema.sql') continue;
          text.split('\n').forEach((line, i) => {
            if (/^\s*--/.test(line)) return;
            if (/\b(stocktakes|stocktake_lines)\b/i.test(line) && forbiddenPropPat.test(line)) {
              hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
            }
          });
        }

        // 2. Check OpenAPI spec for staff-facing stocktake schemas
        if (r === 'lib/api-spec/openapi.yaml') {
          let inStaffSchema = false;
          text.split('\n').forEach((line, i) => {
            if (/^\s*(StocktakeLine|StocktakeStaffDetail|DraftStocktakeLine):/.test(line)) {
              inStaffSchema = true;
            } else if (/^\s*[A-Z]\w+:/.test(line) && !line.includes('properties:')) {
              inStaffSchema = false;
            }
            if (inStaffSchema && forbiddenPropPat.test(line)) {
              hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
            }
          });
        }
      }
      return hits;
    },
  },
  {
    id: 'security-definer-service-role-privileges',
    why: 'Service-role SECURITY DEFINER functions have no auth.uid() context so must not contain auth.uid/is_admin guards, and must enforce explicit REVOKE/GRANT privileges.',
    run: (files) => {
      // Migrations from M1 on, in apply order: a later migration may fix an earlier grant.
      const migs = files
        .filter(({ file }) => isSql(file) && isPostM1Migration(rel(file)))
        .sort((a, b) => rel(a.file).localeCompare(rel(b.file)));

      const fnRe = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+([\w.]+)\s*\(.*?\)\s*RETURNS\s+(\w+)(.*?)\$(\w*)\$(.*?)\$\4\$([^;]*);/gis;
      const grantRe = /\b(GRANT|REVOKE)\s+(?:EXECUTE|ALL(?:\s+PRIVILEGES)?)\s+ON\s+FUNCTION\s+([\w.]+)\s*\(.*?\)\s+(?:TO|FROM)\s+([^;]+);/gis;

      const definers = new Map(); // name -> file of last definition
      // Supabase's default privileges grant EXECUTE on new public functions to anon and
      // authenticated directly, so REVOKE ... FROM public alone removes nothing.
      const roles = new Map(); // name -> Set of roles holding EXECUTE
      const hits = [];

      for (const { file, text } of migs) {
        const r = rel(file);
        // A fresh database builds from the baseline onwards, never running archived migrations.
        // Clear definers and roles when reaching the baseline so prior archived REVOKEs do not
        // mask open privileges on functions recreated by the baseline.
        if (r === 'supabase/migrations/20261130061537_remote_schema.sql') {
          definers.clear();
          roles.clear();
        }
        // Statements in file order, so a REVOKE after a CREATE in the same file applies.
        const events = [];
        for (const m of text.matchAll(fnRe)) events.push({ at: m.index, fn: m });
        for (const m of text.matchAll(grantRe)) events.push({ at: m.index, grant: m });
        events.sort((a, b) => a.at - b.at);

        for (const e of events) {
          if (e.fn) {
            const [, qname, returns, pre, , body, post] = e.fn;
            const name = qname.split('.').pop();
            // RLS policies call is_admin() as the signed-in caller, so it needs auth.uid() and client
            // EXECUTE. Its original migration predates this check; the baseline brings it into scope.
            // Exempt only the known public.is_admin() signature and body, not any function with that name.
            if (
              /^CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.is_admin\s*\(\s*\)\s*RETURNS\s+boolean\b/i.test(e.fn[0]) &&
              body.toLowerCase().trim().replace(/\s+/g, ' ') ===
                "select exists ( select 1 from public.users where id = auth.uid() and role = 'admin' )"
            ) {
              continue;
            }
            // T2 RLS helpers: policies call them as the signed-in caller, like is_admin(). Exempt only the
            // exact public signature and body (multi-tenancy-t2 design note §3).
            const norm = body.toLowerCase().trim().replace(/\s+/g, ' ');
            if (/^CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.is_store_admin\s*\(\s*p_store_id\s+uuid\s*\)/i.test(e.fn[0]) &&
              norm === "select exists ( select 1 from public.users u where u.id = auth.uid() and u.role = 'admin' and u.store_id = p_store_id )") continue;
            if (/^CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.current_store_id\s*\(\s*\)/i.test(e.fn[0]) &&
              norm.startsWith("select case r.role when 'store_api' then public.jwt_store_id()") &&
              norm.includes("(select u.store_id from public.users u where u.id = auth.uid())")) continue;
            // private.public_variant_availability() backs the security_invoker view
            // product_variant_public_availability. Anon must execute it; it returns only
            // variant_id, product_id and available_quantity. Exempt that exact name and schema.
            if (/^private\.public_variant_availability$/i.test(qname)) continue;
            if (!/SECURITY\s+DEFINER/i.test(pre + post) || /^trigger$/i.test(returns)) continue;
            definers.set(name, r);
            if (!roles.has(name)) roles.set(name, new Set(['public', 'anon', 'authenticated']));
            if (/\b(auth\.uid\(\)|is_admin\(\))/i.test(body)) {
              hits.push({ file: r, line: 0, text: `SECURITY DEFINER function "${name}" contains auth.uid() or is_admin() which fails when called via service role client` });
            }
          } else {
            const [, verb, qname, list] = e.grant;
            const set = roles.get(qname.split('.').pop());
            if (!set) continue;
            for (const role of list.split(',').map((s) => s.trim().toLowerCase())) {
              verb.toUpperCase() === 'GRANT' ? set.add(role) : set.delete(role);
            }
          }
        }
      }

      for (const [name, file] of definers) {
        const set = roles.get(name);
        const open = ['public', 'anon', 'authenticated'].filter((role) => set.has(role));
        if (open.length || !set.has('service_role')) {
          hits.push({
            file,
            line: 0,
            text: `SECURITY DEFINER function "${name}" ends with EXECUTE for ${open.join(', ') || 'no client role'}${set.has('service_role') ? '' : ', missing service_role'}; revoke FROM public, anon, authenticated and grant TO service_role`,
          });
        }
      }
      return hits;
    },
  },
  {
    id: 'no-client-insert-policy-on-stock-movements',
    why: 'Every ledger write goes through Express or a definer function. An INSERT (or ALL) policy on stock_movements lets a client token forge movements through PostgREST.',
    run: (files) => {
      const migs = files
        .filter(({ file }) => isSql(file) && /^supabase\/migrations\//.test(rel(file)))
        .sort((a, b) => rel(a.file).localeCompare(rel(b.file)));
      const createRe = /CREATE\s+POLICY\s+"([^"]+)"\s+ON\s+(?:public\.)?stock_movements\b([^;]*);/gi;
      const dropRe = /DROP\s+POLICY\s+(?:IF\s+EXISTS\s+)?"([^"]+)"\s+ON\s+(?:public\.)?stock_movements\b/gi;
      const live = new Map(); // policy name -> file that created it
      for (const { file, text } of migs) {
        const events = [
          ...[...text.matchAll(createRe)].map((m) => ({ at: m.index, create: m })),
          ...[...text.matchAll(dropRe)].map((m) => ({ at: m.index, drop: m })),
        ].sort((a, b) => a.at - b.at);
        for (const e of events) {
          if (e.drop) { live.delete(e.drop[1]); continue; }
          const [, name, rest] = e.create;
          const cmd = /\bFOR\s+(\w+)/i.exec(rest)?.[1].toUpperCase() ?? 'ALL';
          if (cmd === 'INSERT' || cmd === 'ALL') live.set(name, rel(file));
        }
      }
      return [...live].map(([name, file]) => ({ file, line: 0, text: `Policy "${name}" allows client INSERT on stock_movements` }));
    },
  },
  {
    id: 'stocktake-mutations-check-draft-status',
    why: 'Service-role route mutations on stocktakes or stocktake_lines bypass RLS and must explicitly verify draft status to protect posted audit trails.',
    run: (files) => {
      const hits = [];
      for (const { file, text } of files) {
        const r = rel(file);
        if (!r.startsWith('artifacts/api-server/src/routes/')) continue;
        if (!isCode(file)) continue;

        const routeRegex = /router\.(post|patch|put|delete)\s*\(\s*["']([^"']+)["'][\s\S]*?(?=\nrouter\.(?:post|patch|put|delete|get)|export\s+default|$)/g;
        let match;
        while ((match = routeRegex.exec(text)) !== null) {
          const method = match[1];
          const routePath = match[2];
          const handlerCode = match[0];

          const mutatesStocktakes = /\.from\s*\(\s*["'](?:stocktakes|stocktake_lines)["']\s*\)\s*\.\s*(?:insert|update|delete)\b/.test(handlerCode);
          if (mutatesStocktakes) {
            const checksStatus = /\bstatus\b/.test(handlerCode);
            if (!checksStatus) {
              const line = text.slice(0, match.index).split('\n').length;
              hits.push({
                file: r,
                line,
                text: `${method.toUpperCase()} ${routePath} mutates stocktake tables without referencing status`,
              });
            }
          }
        }
      }
      return hits;
    },
  },
  {
    id: 'no-on-hand-reads-on-storefront',
    why: 'Public storefront paths must read availability, never raw physical on_hand.',
    run: (files) => {
      const hits = [];
      const STOREFRONT_PAT = /^artifacts\/store\/src\/(pages|components)\/storefront\//;
      const onHandPat = /\bon_hand\b/;
      for (const { file, text } of files) {
        if (!isCode(file)) continue;
        const r = rel(file);
        if (!STOREFRONT_PAT.test(r)) continue;
        text.split('\n').forEach((line, i) => {
          if (/^\s*(\/\/|\/\*|\*)/.test(line)) return;
          if (onHandPat.test(line)) {
            hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
          }
        });
      }
      return hits;
    },
  },
  {
    id: 'no-sensitive-columns-in-exposed-views',
    why: 'A CREATE VIEW granted to anon or authenticated must set security_invoker = true or expose no sensitive columns.',
    run: (files) => {
      const hits = [];
      const SENSITIVE_COLS = /customer_name|customer_phone|agreed_price|paid_amount|reserved_quantity|deficit_quantity|cost|margin/i;

      function stripSqlComments(sql) {
        return sql
          .replace(/--.*$/gm, (m) => ' '.repeat(m.length))
          .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\r\n]/g, ' '));
      }

      function parseViewDefinitions(rawSqlText) {
        const cleanSql = stripSqlComments(rawSqlText);
        const views = new Map();
        const viewRe = /CREATE\s+(?:OR\s+REPLACE\s+)?VIEW\s+(?:(?:"?public"?\.)?"?(\w+)"?)\s+AS\s+SELECT([\s\S]*?)(?:\bFROM\s+(?:public\.)?[\w."]+|\n\s*FROM\s+)/gi;
        let match;
        while ((match = viewRe.exec(cleanSql)) !== null) {
          const viewName = match[1];
          const selectBody = match[2];
          const line = rawSqlText.slice(0, match.index).split('\n').length;
          const sensitiveMatches = [];
          for (const rawLine of selectBody.split('\n')) {
            const trimmed = rawLine.trim();
            if (!trimmed) continue;
            if (SENSITIVE_COLS.test(trimmed)) {
              sensitiveMatches.push(trimmed.slice(0, 100));
            }
          }
          views.set(viewName, {
            name: viewName,
            line,
            selectBody,
            hasSensitiveCols: sensitiveMatches.length > 0,
            sensitiveMatches,
          });
        }
        return views;
      }

      // 1. Check supabase/schema.sql
      const schemaFile = files.find((f) => rel(f.file) === 'supabase/schema.sql');
      if (schemaFile) {
        const rawText = schemaFile.text;
        const text = stripSqlComments(rawText);
        const views = parseViewDefinitions(rawText);

        for (const [viewName, info] of views) {
          const invokerRe = new RegExp(`ALTER\\s+VIEW\\s+(?:(?:"?public"?\\.)?"?${viewName}"?)\\s+SET\\s*\\(\\s*security_invoker\\s*=\\s*true\\s*\\)`, 'i');
          const inlineInvokerRe = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?VIEW\\s+(?:(?:"?public"?\\.)?"?${viewName}"?)\\s+WITH\\s*\\(\\s*security_invoker\\s*=\\s*true\\s*\\)`, 'i');
          const hasSecurityInvoker = invokerRe.test(text) || inlineInvokerRe.test(text);

          let grantedToAnon = false;
          let grantedToAuth = false;

          const stmtRe = new RegExp(`\\b(GRANT|REVOKE)\\s+([A-Za-z,\\s]+?)\\s+ON\\s+(?:TABLE\\s+|VIEW\\s+)?(?:(?:"?public"?\\.)?"?${viewName}"?)\\b\\s+(TO|FROM)\\s+([^;]+);`, 'gi');
          let stmtMatch;
          while ((stmtMatch = stmtRe.exec(text)) !== null) {
            const action = stmtMatch[1].toUpperCase();
            const targets = stmtMatch[4].toLowerCase();
            const hasAnon = /\banon\b/.test(targets);
            const hasAuth = /\bauthenticated\b/.test(targets);

            if (action === 'GRANT') {
              if (hasAnon) grantedToAnon = true;
              if (hasAuth) grantedToAuth = true;
            } else if (action === 'REVOKE') {
              if (hasAnon || /\ball\b/.test(stmtMatch[2].toLowerCase())) {
                grantedToAnon = false;
              }
              if (hasAuth || /\ball\b/.test(stmtMatch[2].toLowerCase())) {
                grantedToAuth = false;
              }
            }
          }

          const isExposed = grantedToAnon || grantedToAuth;
          if (isExposed && info.hasSensitiveCols && !hasSecurityInvoker) {
            hits.push({
              file: 'supabase/schema.sql',
              line: info.line,
              text: `View "${viewName}" exposed to ${grantedToAnon ? 'anon ' : ''}${grantedToAuth ? 'authenticated' : ''} contains sensitive columns without security_invoker = true`,
            });
          }
        }
      }

      // 2. Check migrations in timestamp order
      const migrationFiles = files
        .filter((f) => /^supabase\/migrations\/.*\.sql$/.test(rel(f.file)))
        .sort((a, b) => rel(a.file).localeCompare(rel(b.file)));

      const migrationViews = new Map();

      for (const mf of migrationFiles) {
        const rawText = mf.text;
        const text = stripSqlComments(rawText);
        const r = rel(mf.file);
        const defs = parseViewDefinitions(rawText);

        for (const [vName, info] of defs) {
          migrationViews.set(vName, {
            ...info,
            file: r,
            hasSecurityInvoker: false,
            grantedToAnon: false,
            grantedToAuth: false,
          });
        }

        for (const [vName, state] of migrationViews) {
          const invokerRe = new RegExp(`ALTER\\s+VIEW\\s+(?:(?:"?public"?\\.)?"?${vName}"?)\\s+SET\\s*\\(\\s*security_invoker\\s*=\\s*true\\s*\\)`, 'i');
          const inlineInvokerRe = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?VIEW\\s+(?:(?:"?public"?\\.)?"?${vName}"?)\\s+WITH\\s*\\(\\s*security_invoker\\s*=\\s*true\\s*\\)`, 'i');
          if (invokerRe.test(text) || inlineInvokerRe.test(text)) {
            state.hasSecurityInvoker = true;
          }

          const stmtRe = new RegExp(`\\b(GRANT|REVOKE)\\s+([A-Za-z,\\s]+?)\\s+ON\\s+(?:TABLE\\s+|VIEW\\s+)?(?:(?:"?public"?\\.)?"?${vName}"?)\\b\\s+(TO|FROM)\\s+([^;]+);`, 'gi');
          let stmtMatch;
          while ((stmtMatch = stmtRe.exec(text)) !== null) {
            const action = stmtMatch[1].toUpperCase();
            const targets = stmtMatch[4].toLowerCase();
            const hasAnon = /\banon\b/.test(targets);
            const hasAuth = /\bauthenticated\b/.test(targets);

            if (action === 'GRANT') {
              if (hasAnon) state.grantedToAnon = true;
              if (hasAuth) state.grantedToAuth = true;
            } else if (action === 'REVOKE') {
              if (hasAnon || /\ball\b/.test(stmtMatch[2].toLowerCase())) {
                state.grantedToAnon = false;
              }
              if (hasAuth || /\ball\b/.test(stmtMatch[2].toLowerCase())) {
                state.grantedToAuth = false;
              }
            }
          }
        }
      }

      for (const [vName, state] of migrationViews) {
        const isExposed = state.grantedToAnon || state.grantedToAuth;
        if (isExposed && state.hasSensitiveCols && !state.hasSecurityInvoker) {
          hits.push({
            file: state.file,
            line: state.line,
            text: `View "${vName}" exposed to ${state.grantedToAnon ? 'anon ' : ''}${state.grantedToAuth ? 'authenticated' : ''} contains sensitive columns without security_invoker = true`,
          });
        }
      }

      return hits;
    },
  },
  {
    id: 'no-client-writes-on-counter-sale-payments',
    why: 'counter_sale_payments is an append-only settlement ledger written only by service_role definer functions. No client token (anon or authenticated) may be granted INSERT, UPDATE, or DELETE privileges or policies.',
    run: (files) => {
      const migs = files
        .filter(({ file }) => isSql(file) && /^supabase\/migrations\//.test(rel(file)))
        .sort((a, b) => rel(a.file).localeCompare(rel(b.file)));

      const hits = [];
      const grantRe = /\bGRANT\s+([^;]+?)\s+ON\s+([^;]+?)\s+TO\s+([^;]+);/gi;
      const policyRe = /CREATE\s+POLICY\s+(?:"([^"]+)"|(\w+))\s+ON\s+(?:(?:"?public"?\.)?"?counter_sale_payments"?)\b([^;]*);/gi;
      const tableMatchRe = /(?:^|[\s,])(?:"?public"?\s*\.\s*)?"?counter_sale_payments"?(?:[\s,]|$)/i;

      for (const { file, text } of migs) {
        const r = rel(file);
        const clean = text.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');

        // 1. Table privilege grants
        for (const m of clean.matchAll(grantRe)) {
          const privs = m[1].toUpperCase();
          const targetObjects = m[2].trim();
          const targetRoles = m[3].toLowerCase();
          const targetsClient = /\b(anon|authenticated|public)\b/.test(targetRoles);
          const hasWritePriv = /\b(ALL|INSERT|UPDATE|DELETE)\b/.test(privs);
          if (!targetsClient || !hasWritePriv) continue;

          const isAllTables = /\bALL\s+TABLES\s+IN\s+SCHEMA\b/i.test(targetObjects);
          const mentionsTable = tableMatchRe.test(targetObjects);

          if (isAllTables || mentionsTable) {
            hits.push({
              file: r,
              line: 0,
              text: `Migration grants ${privs.trim()} on ${isAllTables ? targetObjects : 'counter_sale_payments'} to client role: ${m[3].trim()}`,
            });
          }
        }

        // 2. RLS policies
        for (const m of clean.matchAll(policyRe)) {
          const policyName = m[1] || m[2];
          const policyBody = m[3];
          const cmd = /\bFOR\s+(\w+)/i.exec(policyBody)?.[1]?.toUpperCase() ?? 'ALL';
          const toMatch = /\bTO\s+([^;]+?)(?:\s+USING|\s+WITH\s+CHECK|$)/i.exec(policyBody);
          const toClause = toMatch ? toMatch[1].toLowerCase() : 'public';
          const targetsClient = /\b(anon|authenticated|public)\b/.test(toClause);
          const isWrite = ['INSERT', 'UPDATE', 'DELETE', 'ALL'].includes(cmd);
          if (targetsClient && isWrite) {
            hits.push({
              file: r,
              line: 0,
              text: `Policy "${policyName}" allows client ${cmd} on counter_sale_payments to ${toClause.trim()}`,
            });
          }
        }
      }
      return hits;
    },
  },
  {
    id: 'post-counter-sale-writes-payments',
    why: 'post_counter_sale must record settlement rows atomically. The last migration defining it must insert into counter_sale_payments so later CREATE OR REPLACE statements do not drop payments.',
    run: (files) => {
      const migs = files
        .filter(({ file }) => isSql(file) && /^supabase\/migrations\//.test(rel(file)))
        .sort((a, b) => rel(a.file).localeCompare(rel(b.file)));

      let lastDefiningFile = null;
      let lastFileText = null;

      for (const { file, text } of migs) {
        if (/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?post_counter_sale\b/i.test(text)) {
          lastDefiningFile = rel(file);
          lastFileText = text;
        }
      }

      if (!lastDefiningFile) return [];

      const clean = lastFileText.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      const writesPayments = /INSERT\s+INTO\s+(?:public\.)?counter_sale_payments\b/i.test(clean);

      if (!writesPayments) {
        return [{
          file: lastDefiningFile,
          line: 0,
          text: `Last migration defining post_counter_sale ("${lastDefiningFile}") does not insert into counter_sale_payments`,
        }];
      }

      return [];
    },
  },
  {
    id: 'no-non-tracked-variant-movements',
    why: 'Non-tracked variants (services, custom gift wrap) must never record movements in the ledger.',
    run: (files) => {
      const hits = [];
      for (const { file, text } of files) {
        if (!isSql(file)) continue;
        const r = rel(file);
        const isM4OrLater = (/^supabase\/migrations\/(\d{14})/.exec(r)?.[1] ?? '') >= '20261113231000';
        if (!isM4OrLater) continue;
        if (text.includes('FUNCTION trg_apply_stock_movement') && (!text.includes('track_stock') || !text.includes('ST030'))) {
          hits.push({ file: r, line: 0, text: 'trg_apply_stock_movement must check track_stock and raise ST030' });
        }
        if (text.includes('FUNCTION public.post_counter_sale(') && !text.includes('track_stock = true')) {
          hits.push({ file: r, line: 0, text: 'post_counter_sale must filter track_stock = true for movements' });
        }
        if (text.includes('FUNCTION public.post_pending_counter_sale(') && !text.includes('track_stock = true')) {
          hits.push({ file: r, line: 0, text: 'post_pending_counter_sale must filter track_stock = true for movements' });
        }
        if (text.includes('FUNCTION public.decrement_order_stock(') && !text.includes('track_stock')) {
          hits.push({ file: r, line: 0, text: 'decrement_order_stock must check track_stock' });
        }
        if (text.includes('FUNCTION public.void_counter_sale(') && !text.includes('track_stock = true')) {
          hits.push({ file: r, line: 0, text: 'void_counter_sale must filter track_stock = true for movements' });
        }
      }
      return hits;
    },
  },
  {
    id: 'signals-have-one-derivation',
    why: 'Stock signals have exactly one derivation in SQL RPCs; no duplicate TypeScript engine and no swallowed RPC errors.',
    run: (files) => {
      const hits = [];
      for (const { file, text } of files) {
        const r = rel(file);
        if (r.startsWith('artifacts/api-server/src/lib/') && /inventory-signals/i.test(r)) {
          hits.push({ file: r, line: 0, text: 'Duplicate signals derivation file in lib/ is forbidden; SQL RPCs are the single source of truth' });
        }
        if (r === 'artifacts/api-server/src/routes/admin/inventory-signals.ts') {
          const emptyCatchRegex = /catch\s*(?:\([^)]*\))?\s*\{\s*\}/g;
          if (emptyCatchRegex.test(text)) {
            hits.push({ file: r, line: 0, text: 'Empty catch block forbidden in inventory-signals.ts; RPC errors must return 500' });
          }
        }
      }
      return hits;
    },
  },
  {
    id: 'no-undispatched-notification-type',
    why: 'Every notification type in NotifType union must have an explicit dispatch branch in queueNotification.',
    run: (files) => {
      const hits = [];
      const notifFile = files.find(({ file }) => rel(file) === 'artifacts/api-server/src/lib/notifications.ts');
      if (!notifFile) return hits;
      const { file, text } = notifFile;
      const r = rel(file);

      const typeMatch = /type\s+NotifType\s*=\s*([^;]+);/.exec(text);
      if (!typeMatch) {
        hits.push({ file: r, line: 0, text: 'Could not find NotifType definition in notifications.ts' });
        return hits;
      }
      const rawTypes = [...typeMatch[1].matchAll(/["']([^"']+)["']/g)].map((m) => m[1]);
      for (const t of rawTypes) {
        const handled = text.includes(`"${t}"`) && (text.includes(`type === "${t}"`) || text.includes(`case "${t}"`));
        if (!handled) {
          hits.push({ file: r, line: 0, text: `Notification type "${t}" has no dispatch branch in queueNotification` });
        }
      }
      return hits;
    },
  },
  {
    id: 'i18n-keys-exist-in-dictionaries',
    why: 'A t() key absent from the dictionaries renders as the raw key in the UI. Admin.Nav.reservations shipped missing from all three through three green CI runs.',
    run: (files) => {
      const hits = [];
      const DICT = 'artifacts/store/src/lib/i18n/messages/az.ts';
      const dict = files.find(({ file }) => rel(file) === DICT);
      // Only az is parsed: en.ts and ru.ts are declared `const x: MessageSchema`, so a key
      // missing from either is a typecheck error, not something this check has to find.
      if (!dict) return hits;

      // The dictionary is a formatted object literal. Walk it by brace depth, keeping the key
      // path, and collect every string leaf as a dotted key.
      const keys = new Set();
      const stack = [];
      for (const raw of dict.text.split('\n')) {
        const line = raw.trim();
        const open = /^"?([A-Za-z_]\w*)"?\s*:\s*\{$/.exec(line);
        if (open) { stack.push(open[1]); continue; }
        if (line.startsWith('}')) { stack.pop(); continue; }
        const leaf = /^"?([A-Za-z_]\w*)"?\s*:\s*(?:"|'|`)/.exec(line);
        if (leaf) keys.add([...stack, leaf[1]].join('.'));
      }
      // A silent parser failure would make this check pass on everything. Fail loudly instead.
      if (keys.size < 500 || !keys.has('HomePage.hero.title')) {
        hits.push({ file: DICT, line: 0, text: `dictionary parse produced ${keys.size} keys and no HomePage.hero.title — the parser, not the dictionary, is wrong` });
        return hits;
      }

      const USES = [/\bt\(\s*"([A-Za-z_][\w.]*)"/g, /\blabelKey\s*:\s*"([A-Za-z_][\w.]*)"/g];
      for (const { file, text } of files) {
        const r = rel(file);
        if (!r.startsWith('artifacts/store/src/')) continue;
        if (r.startsWith('artifacts/store/src/lib/i18n/')) continue;
        // Tests that assert the t() fallback must name a key that is deliberately absent.
        if (/\/__tests__\//.test(r) || /\.(test|spec)\.tsx?$/.test(r)) continue;
        if (!/\.tsx?$/.test(r)) continue;
        text.split('\n').forEach((line, i) => {
          for (const re of USES) {
            re.lastIndex = 0;
            let m;
            while ((m = re.exec(line))) {
              const k = m[1];
              // A dotted key is a dictionary path; a bare word is a local variable or one of
              // this codebase's several non-i18n t() calls.
              if (!k.includes('.')) continue;
              if (!keys.has(k)) hits.push({ file: r, line: i + 1, text: `i18n key "${k}" is not in the dictionaries` });
            }
          }
        });
      }
      return hits;
    },
  },
  {
    id: 'no-auth-metadata-role-reads',
    why: 'user_metadata is writable by the user themselves, so a role read from auth metadata is a privilege escalation. public.users.role is the only source of authority in the API; writing a role into metadata is not flagged, reading it is.',
    run: (files) => {
      const hits = [];
      // metadata.role, metadata?.role, metadata["role"], metadata?.["role"]
      const readRe = /\b(?:user_metadata|app_metadata)\s*(?:\??\.\s*role\b|(?:\?\.)?\s*\[\s*['"`]role['"`]\s*\])/;
      for (const { file, text } of files) {
        if (!isCode(file)) continue;
        const r = rel(file);
        if (!r.startsWith('artifacts/api-server/src/')) continue;
        text.split('\n').forEach((line, i) => {
          if (/^\s*(\/\/|\/\*|\*)/.test(line)) return;
          if (readRe.test(line)) hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
        });
      }
      return hits;
    },
  },
  {
    id: 'admin-client-allow-list',
    why: 'getAdminSupabase() is the service-role client and bypasses RLS, so a route that uses it directly reads and writes every store. Routes must use the store-scoped handle (req.db / storeDb(req)); only the files listed here may call getAdminSupabase(). Each route-group PR of the T3 API scoping shrinks the baseline (docs/design-notes/t3-api-store-scoping.md).',
    run: (files) => {
      const hits = [];
      const allowed = [
        'artifacts/api-server/src/lib/supabase.ts',
        'artifacts/api-server/src/lib/store-db.ts',
        'artifacts/api-server/src/lib/control-plane-supabase.ts',
        'artifacts/api-server/src/index.ts',
        'artifacts/api-server/src/middlewares/storeContext.ts',
        'artifacts/api-server/src/middlewares/requireAdmin.ts',
        'artifacts/api-server/src/middlewares/requireStaffOrAdmin.ts',
        'artifacts/api-server/src/middlewares/requireUser.ts',
        'artifacts/api-server/src/routes/store-by-host.ts',
        'artifacts/api-server/src/lib/request-store.ts', // store_domains host lookup (sign-in store)
        'artifacts/api-server/src/lib/store-origins.ts', // store_domains lookup for CORS
        'artifacts/api-server/src/lib/messaging-credentials.ts', // server-only table: store_api has no grants on messaging_credentials
        'artifacts/api-server/src/lib/whatsapp.ts', // reads the sending store's name and phone by explicit store_id
        'artifacts/api-server/src/routes/public-signup.ts', // creates stores: platform route, no store context
        'artifacts/api-server/src/routes/store-metrics.ts',
        'artifacts/api-server/src/lib/store-hooks/quota-io.ts',
      ];
      for (const { file, text } of files) {
        if (!isCode(file)) continue;
        const r = rel(file);
        if (!r.startsWith('artifacts/api-server/src/') || r.includes('/__tests__/')) continue;
        if (allowed.includes(r) || r.startsWith('artifacts/api-server/src/lib/platform/') || r.startsWith('artifacts/api-server/src/routes/platform/')) continue;
        text.split('\n').forEach((line, i) => {
          if (/^\s*(\/\/|\/\*|\*)/.test(line)) return;
          if (/\bgetAdminSupabase\s*\(/.test(line)) hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
        });
      }
      return hits;
    },
  },
  {
    id: 'role-written-only-by-users-route',
    why: 'Role mutations must go through set_user_role so audit_log records the actor and old role, and trg_users_keep_one_admin enforces that at least one admin remains. No file in the API may write role to users directly, and set_user_role may only be called by the admin users route, the first-run bootstrap route and the store provisioning owner step.',
    run: (files) => {
      const hits = [];
      const setRolePat = /\bset_user_role\b/;
      const roleWritePat = /\.from\(\s*['"]users['"]\s*\)[\s\S]{0,300}?\.(?:update|upsert|insert)\s*\(\s*\{[\s\S]{0,300}?\brole\b/;
      for (const { file, text } of files) {
        if (!isCode(file)) continue;
        const r = rel(file);
        if (!r.startsWith('artifacts/api-server/src/')) continue;

        const mayCallSetRole = r === 'artifacts/api-server/src/routes/admin/users.ts'
          || r === 'artifacts/api-server/src/routes/bootstrap.ts' // first admin: the role still goes through set_user_role
          || r === 'artifacts/api-server/src/lib/platform/provision-steps.ts' // first admin of a newly provisioned store
          || r === 'artifacts/api-server/src/lib/store-rpc.ts'; // name list only, no call
        if (!mayCallSetRole) {
          text.split('\n').forEach((line, i) => {
            if (/^\s*(\/\/|\/\*|\*)/.test(line)) return;
            if (setRolePat.test(line)) {
              hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
            }
          });
        }

        let m;
        const re = new RegExp(roleWritePat.source, 'g');
        while ((m = re.exec(text)) !== null) {
          const line = text.slice(0, m.index).split('\n').length;
          hits.push({ file: r, line, text: m[0].replace(/\s+/g, ' ').slice(0, 140) });
        }
      }
      return hits;
    },
  },
  {
    id: 'm4b-no-functions-on-stock-or-sales',
    why: 'No migration named *_m4b_* may contain FUNCTION together with stock_movements, counter_sales or counter_sale_payments.',
    run: (files) => {
      const hits = [];
      const migs = files.filter(
        ({ file }) => isSql(file) && /^supabase\/migrations\/.*_m4b_.*\.sql$/i.test(rel(file))
      );
      for (const { file, text } of migs) {
        const r = rel(file);
        const clean = text.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
        if (/\bFUNCTION\b/i.test(clean) && /\b(stock_movements|counter_sales|counter_sale_payments)\b/i.test(clean)) {
          hits.push({
            file: r,
            line: 0,
            text: `M4b migration "${r}" contains FUNCTION together with stock_movements, counter_sales or counter_sale_payments`,
          });
        }
      }
      return hits;
    },
  },
  {
    id: 'no-client-grants-on-admin-inbox-seen',
    why: 'admin_inbox_seen contains admin read markers; no GRANT TO anon or TO authenticated is permitted.',
    run: (files) => {
      const migs = files.filter(
        ({ file }) => isSql(file) && /^supabase\/migrations\//.test(rel(file))
      );
      const hits = [];
      const grantRe = /\bGRANT\s+([^;]+?)\s+ON\s+([^;]+?)\s+TO\s+([^;]+);/gi;
      const tableMatchRe = /(?:^|[\s,])(?:"?public"?\s*\.\s*)?"?admin_inbox_seen"?(?:[\s,]|$)/i;

      for (const { file, text } of migs) {
        const r = rel(file);
        const clean = text.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');

        for (const m of clean.matchAll(grantRe)) {
          const privs = m[1].toUpperCase();
          const targetObjects = m[2].trim();
          const targetRoles = m[3].toLowerCase();
          const targetsClient = /\b(anon|authenticated)\b/.test(targetRoles);
          if (!targetsClient) continue;

          const isAllTables = /\bALL\s+TABLES\s+IN\s+SCHEMA\b/i.test(targetObjects);
          const mentionsTable = tableMatchRe.test(targetObjects);

          if (isAllTables || mentionsTable) {
            hits.push({
              file: r,
              line: 0,
              text: `Migration grants ${privs.trim()} on ${isAllTables ? targetObjects : 'admin_inbox_seen'} to client role: ${m[3].trim()}`,
            });
          }
        }
      }
      return hits;
    },
  },
  {
    id: 'delivery-fee-azn-writers',
    why: 'delivery_fee_azn on orders must be written only by set_order_delivery_fee RPC and the order insert in routes/orders.ts.',
    run: (files) => {
      const hits = [];
      const orderFeeWritePat = /\.from\(\s*['"]orders['"]\s*\)[\s\S]{0,400}?\.(?:update|upsert|insert)\s*\(\s*\{[\s\S]{0,400}?\bdelivery_fee_azn\b/;
      for (const { file, text } of files) {
        if (!isCode(file)) continue;
        const r = rel(file);
        if (!r.startsWith('artifacts/api-server/src/') && !r.startsWith('artifacts/store/src/')) continue;
        if (r === 'artifacts/api-server/src/routes/orders.ts') continue;
        if (/\/__tests__\//.test(r) || /\.(test|spec)\.tsx?$/.test(r)) continue;

        let m;
        const re = new RegExp(orderFeeWritePat.source, 'g');
        while ((m = re.exec(text)) !== null) {
          const line = text.slice(0, m.index).split('\n').length;
          hits.push({ file: r, line, text: m[0].replace(/\s+/g, ' ').slice(0, 140) });
        }
      }
      return hits;
    },
  },
  {
    id: 'total-azn-writers',
    why: 'total_azn on orders must be written by no code under artifacts/ except the order insert in routes/orders.ts.',
    run: (files) => {
      const hits = [];
      const totalWritePat = /\.from\(\s*['"]orders['"]\s*\)[\s\S]{0,400}?\.(?:update|upsert|insert)\s*\(\s*\{[\s\S]{0,400}?\btotal_azn\b/;
      for (const { file, text } of files) {
        if (!isCode(file)) continue;
        const r = rel(file);
        if (!r.startsWith('artifacts/')) continue;
        if (r === 'artifacts/api-server/src/routes/orders.ts') continue;
        if (/\/__tests__\//.test(r) || /\.(test|spec)\.tsx?$/.test(r)) continue;

        let m;
        const re = new RegExp(totalWritePat.source, 'g');
        while ((m = re.exec(text)) !== null) {
          const line = text.slice(0, m.index).split('\n').length;
          hits.push({ file: r, line, text: m[0].replace(/\s+/g, ' ').slice(0, 140) });
        }
      }
      return hits;
    },
  },
  {
    id: 'no-coalesce-delivery-fee',
    why: 'NULL delivery_fee_azn means fee not yet agreed; COALESCE or ?? 0 silently turns unknown fee into free delivery.',
    run: (files) => {
      const hits = [];
      const coalescePat = /\bCOALESCE\s*\(\s*delivery_fee_azn\b/i;
      const nullishZeroPat = /\bdelivery_fee_azn\s*\?\?\s*0\b/;
      for (const { file, text } of files) {
        if (!isCode(file) && !isSql(file)) continue;
        const r = rel(file);
        if (!r.startsWith('artifacts/') && !r.startsWith('supabase/migrations/')) continue;
        if (/\/__tests__\//.test(r) || /\.(test|spec)\.tsx?$/.test(r)) continue;

        text.split('\n').forEach((line, i) => {
          if (/^\s*(\/\/|\/\*|\*|--)/.test(line)) return;
          if (coalescePat.test(line) || nullishZeroPat.test(line)) {
            hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
          }
        });
      }
      return hits;
    },
  },
  {
    id: 'delivery-fee-single-source',
    why: 'No numeric literal assigned to a delivery identifier under store/src; no digit under a deliver dictionary key; quoteDelivery and orderTotal defined only in lib/order-pricing.',
    run: (files) => {
      const hits = [];
      const assignLiteralPat = /\b([a-zA-Z0-9_]*delivery[a-zA-Z0-9_]*)\s*(?::\s*number\s*)?=\s*\d+(?:\.\d+)?\b/i;

      for (const { file, text } of files) {
        if (!isCode(file)) continue;
        const r = rel(file);

        // 1. In artifacts/store/src (excluding tests): no numeric literal assigned to an identifier containing 'delivery'
        if (r.startsWith('artifacts/store/src/')) {
          if (!/\/__tests__\//.test(r) && !/\.(test|spec)\.tsx?$/.test(r)) {
            text.split('\n').forEach((line, i) => {
              if (/^\s*(\/\/|\/\*|\*)/.test(line)) return;
              if (assignLiteralPat.test(line)) {
                hits.push({ file: r, line: i + 1, text: `Numeric literal assigned to delivery identifier: ${line.trim().slice(0, 120)}` });
              }
            });
          }
        }

        // 2. Dictionary strings under deliver keys cannot hold digits (except estimatedDelivery)
        if (r.startsWith('artifacts/store/src/lib/i18n/messages/')) {
          text.split('\n').forEach((line, i) => {
            const m = /^\s*([a-zA-Z0-9_]+)\s*:\s*["'`]/.exec(line);
            if (m) {
              const k = m[1];
              if (/deliver/i.test(k) && k !== 'estimatedDelivery' && /\d/.test(line)) {
                hits.push({ file: r, line: i + 1, text: `Digit found under deliver key "${k}": ${line.trim().slice(0, 120)}` });
              }
            }
          });
        }

        // 3. quoteDelivery and orderTotal defined only in lib/order-pricing
        if (r.startsWith('artifacts/')) {
          if (/(?:function\s+quoteDelivery\b|const\s+quoteDelivery\s*=)/.test(text)) {
            hits.push({ file: r, line: 0, text: `quoteDelivery defined outside lib/order-pricing in ${r}` });
          }
          if (/(?:function\s+orderTotal\b|const\s+orderTotal\s*=)/.test(text)) {
            hits.push({ file: r, line: 0, text: `orderTotal defined outside lib/order-pricing in ${r}` });
          }
        }
      }
      return hits;
    },
  },
  {
    id: 'orders-status-writers',
    why: 'orders.status must be written only by routes/admin/orders.ts and the cancel-restock path.',
    run: (files) => {
      const hits = [];
      const statusWritePat = /\.from\(\s*['"]orders['"]\s*\)[\s\S]{0,300}?\.(?:update|upsert)\s*\(\s*\{[\s\S]{0,300}?\bstatus\b/;
      for (const { file, text } of files) {
        if (!isCode(file)) continue;
        const r = rel(file);
        if (!r.startsWith('artifacts/api-server/src/') && !r.startsWith('artifacts/store/src/')) continue;
        if (r === 'artifacts/api-server/src/routes/admin/orders.ts') continue;
        if (/\/__tests__\//.test(r) || /\.(test|spec)\.tsx?$/.test(r)) continue;

        let m;
        const re = new RegExp(statusWritePat.source, 'g');
        while ((m = re.exec(text)) !== null) {
          const line = text.slice(0, m.index).split('\n').length;
          hits.push({ file: r, line, text: m[0].replace(/\s+/g, ' ').slice(0, 140) });
        }
      }
      return hits;
    },
  },
  {
    id: 'no-raw-req-body-destructure',
    why: 'Every admin route must validate req.body with Zod before reading any field (API-010).',
    run: (files) => {
      const hits = [];
      for (const { file, text } of files) {
        if (!isCode(file)) continue;
        const r = rel(file);
        if (!r.startsWith('artifacts/api-server/src/routes/admin/')) continue;
        text.split('\n').forEach((line, i) => {
          if (/^\s*(\/\/|\/\*|\*)/.test(line)) return;
          if (!/\breq\.body\b/.test(line)) return;
          if (/\.safeParse\(\s*req\.body(?:\s*\?\?\s*\{\})?\s*\)/.test(line)) return;
          hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
        });
      }
      return hits;
    },
  },
);

checks.push({
  id: 'admin-routes-in-openapi',
  why: 'lib/api-spec/openapi.yaml is the contract the generated client and Zod schemas come from. An /admin route missing from it has no types, so a server-side rename breaks the panel at runtime (API-014).',
  run: (files) => {
    const specFile = path.join(ROOT, 'lib', 'api-spec', 'openapi.yaml');
    const specText = existsSync(specFile) ? readFileSync(specFile, 'utf8') : '';
    // "METHOD /path/{}" for every operation under paths:; parameter names do not matter.
    const documented = new Set();
    let cur = null;
    for (const line of specText.split('\n')) {
      const p = /^ {2}(\/\S*):\s*$/.exec(line);
      if (p) { cur = p[1].replace(/\{\w+\}/g, '{}'); continue; }
      const m = /^ {4}(get|post|put|patch|delete):/.exec(line);
      if (m && cur) documented.add(m[1].toUpperCase() + ' ' + cur);
    }
    const hits = [];
    const reg = /\brouter\.(get|post|put|patch|delete)\(\s*(\[[^\]]*\]|"[^"]*"|'[^']*')/g;
    for (const { file, text } of files) {
      const r = rel(file);
      if (!r.startsWith('artifacts/api-server/src/routes/') || !isCode(file)) continue;
      for (const m of text.matchAll(reg)) {
        for (const lit of m[2].match(/(["'])[^"']*\1/g) ?? []) {
          const route = lit.slice(1, -1);
          if (!route.startsWith('/admin')) continue;
          const key = m[1].toUpperCase() + ' ' + route.replace(/:\w+/g, '{}');
          if (documented.has(key)) continue;
          const line = text.slice(0, m.index).split('\n').length;
          hits.push({ file: r, line, text: m[1].toUpperCase() + ' ' + route + ' has no operation in lib/api-spec/openapi.yaml' });
        }
      }
    }
    return hits;
  },
});

/* ------------------------------------------------------------------- main */

const key = (c, h) => `${c}|${h.file}|${h.text}`;

const files = [];
for (const f of await walk(ROOT)) {
  if (!isCode(f) && !isSql(f)) continue;
  try {
    const s = await stat(f);
    if (s.size > 2_000_000) continue;
    const text = await readFile(f, 'utf8');
    files.push({ file: f, text: isSql(f) ? readableSql(text) : text });
  } catch { /* unreadable, skip */ }
}

let baseline = [];
if (existsSync(BASELINE)) {
  try { baseline = JSON.parse(await readFile(BASELINE, 'utf8')).known ?? []; } catch { baseline = []; }
}
const known = new Set(baseline);

const all = [];
for (const c of checks) for (const h of c.run(files)) all.push({ check: c.id, why: c.why, ...h });

if (UPDATE) {
  const payload = { generated: new Date().toISOString(), known: all.map((h) => key(h.check, h)) };
  await writeFile(BASELINE, JSON.stringify(payload, null, 2) + '\n');
  console.log(`baseline updated: ${payload.known.length} known violation(s)`);
  process.exit(0);
}

const fresh = all.filter((h) => !known.has(key(h.check, h)));
const carried = all.length - fresh.length;

for (const c of checks) {
  const n = all.filter((h) => h.check === c.id).length;
  const f = fresh.filter((h) => h.check === c.id).length;
  console.log(`${f ? 'FAIL' : 'ok  '}  ${c.id.padEnd(32)} ${n} total, ${f} new`);
}

if (fresh.length) {
  console.log('\nNew violations:\n');
  for (const h of fresh) {
    console.log(`  [${h.check}] ${h.file}${h.line ? ':' + h.line : ''}`);
    console.log(`      ${h.text}`);
    console.log(`      why: ${h.why}\n`);
  }
}
if (carried) console.log(`${carried} violation(s) carried in baseline (run with --strict to fail on these).`);

if (fresh.length) { console.error(`\nFAILED: ${fresh.length} new violation(s).`); process.exit(1); }
if (STRICT && carried) { console.error(`\nFAILED (--strict): ${carried} baseline violation(s) remain.`); process.exit(1); }
console.log('\nAll invariant checks passed.');
