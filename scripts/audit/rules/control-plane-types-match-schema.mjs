import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './_shared.mjs';

// The control-plane types are hand-written, so the typecheck trusts whatever columns they list. Three columns of
// control_plane.stores existed only there and the platform pages answered 400 (issue #378). Every table and column
// in the types must be in the schema snapshot, which the migrations generate.
const TYPES = 'artifacts/supabase-types/src/control-plane-database.types.ts';
const SNAPSHOT = 'supabase/schema.snapshot.txt';

function snapshotColumns(text) {
  const cols = new Map();
  for (const m of text.matchAll(/^column \| control_plane\.(\w+)\.(\w+) \|/gm)) {
    if (!cols.has(m[1])) cols.set(m[1], new Set());
    cols.get(m[1]).add(m[2]);
  }
  return cols;
}

// Row fields of each table under `Tables:` (indentation as the file is written).
function typeColumns(text) {
  const out = [];
  let table = null;
  let inTables = false;
  let inRow = false;
  text.split('\n').forEach((line, i) => {
    if (/^ {4}Tables: \{/.test(line)) { inTables = true; return; }
    if (/^ {4}(Views|Functions|Enums|CompositeTypes): \{/.test(line)) { inTables = false; return; }
    if (!inTables) return;
    const t = /^ {6}(\w+): \{$/.exec(line);
    if (t) { table = t[1]; inRow = false; out.push({ table, column: null, line: i + 1 }); return; }
    const s = /^ {8}(Row|Insert|Update|Relationships):/.exec(line);
    if (s) { inRow = s[1] === 'Row'; return; }
    const c = /^ {10}(\w+)\??:/.exec(line);
    if (c && inRow && table) out.push({ table, column: c[1], line: i + 1 });
  });
  return out;
}

export default {
  id: 'control-plane-types-match-schema',
  why: 'Every control-plane table and column in the hand-written types exists in the migrations (schema.snapshot.txt), so the typecheck cannot pass a query PostgREST refuses (issue #378).',
  run: () => {
    const typesPath = path.join(ROOT, TYPES);
    const snapPath = path.join(ROOT, SNAPSHOT);
    if (!existsSync(typesPath) || !existsSync(snapPath)) return [];
    const db = snapshotColumns(readFileSync(snapPath, 'utf8'));
    const hits = [];
    for (const { table, column, line } of typeColumns(readFileSync(typesPath, 'utf8'))) {
      if (column === null) {
        if (!db.has(table)) hits.push({ file: TYPES, line, text: `table control_plane.${table} is not in ${SNAPSHOT}` });
      } else if (db.has(table) && !db.get(table).has(column)) {
        hits.push({ file: TYPES, line, text: `column control_plane.${table}.${column} is not in ${SNAPSHOT}` });
      }
    }
    return hits;
  },
};
