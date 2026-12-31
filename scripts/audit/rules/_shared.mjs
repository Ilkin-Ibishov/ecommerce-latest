// Helpers shared by the invariant rules (one file per rule in ./rules) and the runner.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCRIPT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
// --root <dir> scans another tree (used by the fixture test); the baseline stays this repo's.
const rootArg = process.argv.indexOf('--root');
export const ROOT = rootArg > -1 ? path.resolve(process.argv[rootArg + 1]) : SCRIPT_ROOT;


// The SQL archived when the schema was squashed keeps its original path here, so every check still
// reads it, in the same order, and baseline.json entries still match.
export const rel = (f) => path.relative(ROOT, f).split(path.sep).join('/')
  .replace(/^supabase\/archive\/pre-baseline\/(migrations\/|schema\.sql$)/, 'supabase/$1');
// The Supabase CLI writes "public"."name" and "anon", which the checks' patterns do not match, so
// generated SQL would pass unread. Unquote schema-qualified names and roles. Policy names keep their
// quotes, and no line moves.
// Replace each block comment with one space when it is on one line and contains no quote (' or ")
// and no semicolon (;). This limit keeps a string such as 'image/*' from hiding code after it.
export const readableSql = (text) => text
  .replace(/\/\*[^\r\n'";]*?\*\//g, ' ')
  .replace(/"(\w+)"\."(\w+)"/g, '$1.$2')
  .replace(/"(anon|authenticated|service_role|postgres)"/g, '$1');
export const isCode = (f) => /\.(ts|tsx|js|mjs|cjs)$/.test(f);
export const isSql = (f) => /\.sql$/.test(f);
// Migrations from M1 on (20261104...), whatever their exact timestamp.
export const isPostM1Migration = (r) => (/^supabase\/migrations\/(\d{14})/.exec(r)?.[1] ?? '') >= '20261104000000';

/**
 * Files permitted to change a quantity directly. Everything else must go through them.
 * Keep this list SHORT — it is the blast radius of the ledger invariant.
 */
export const LEDGER_ALLOWLIST = [
  /^artifacts\/api-server\/src\/lib\/inventory\//,
  /^supabase\/migrations\/\d+_.*(ledger|stock_movement)/,
  /^scripts\/audit\//,
];

// Every `import … from '…'` statement (one line or several) and side-effect `import '…'`, as [start, end) offsets.
// `import(` is a dynamic import (an expression), so it is never taken for a statement.
const IMPORT_STATEMENT = /^[ \t]*import(?=[\s{*'"])(?!\s*\()(?:[^;'"`]|'[^']*'|"[^"]*")*?(?:\bfrom\s*)?['"][^'"]*['"][ \t]*;?/gm;

/**
 * The source with every import statement blanked to spaces, newlines kept, so line numbers stay. A rule that looks
 * for a name's use then never reads the name inside a multi-line `import {\n  NAME,\n}` as a use (#910).
 */
export function blankImports(text) {
  return text.replace(IMPORT_STATEMENT, (m) => m.replace(/[^\n]/g, ' '));
}

/**
 * The source with every `//` and block comment blanked to spaces, newlines kept. Strings and template literals are
 * left as they are, so "https://…" stays code. Rules then never read commented-out code as code, and never miss code
 * that follows a block comment on the same line (#910 review).
 */
export function blankComments(text) {
  let out = '';
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      out += ch;
      if (ch === '\\') { out += text[i + 1] ?? ''; i++; } else if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      out += ch;
    } else if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') { out += ' '; i++; }
      if (i < text.length) out += '\n';
    } else if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end === -1 ? text.length : end + 2;
      out += text.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop - 1;
    } else {
      out += ch;
    }
  }
  return out;
}

/** Imports and comments blanked: what a rule reads as code. */
export const codeOnly = (text) => blankImports(blankComments(text));
