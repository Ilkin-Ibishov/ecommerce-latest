import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { ROOT, rel, isSql } from './_shared.mjs';

const BANNED = /\b(gift|hediyy[eə]|giftbox|flower|pharmac|restaurant)\w*/i;
// In a snake_case name the word follows an underscore, where \b does not match.
const BANNED_PART = /(^|_)(gift|hediyy[eə]|flower|pharmac|restaurant)/i;
const SNAPSHOT = 'supabase/schema.snapshot.txt';
// #447: thin wrappers kept for the API deployed before the rename, until a later migration drops them (#640).
const LEGACY_FUNCTIONS = new Set(['save_gift_box', 'break_gift_boxes']);

// New tables, types and columns, as their migrations write them.
function migrationHits(files) {
  const hits = [];
  for (const { file, text } of files) {
    if (!isSql(file)) continue;
    text.split('\n').forEach((line, i) => {
      if (/^\s*(create\s+(table|type)|alter\s+table\s+\S+\s+add\s+column)/i.test(line) && BANNED.test(line))
        hits.push({ file: rel(file), line: i + 1, text: line.trim().slice(0, 140) });
    });
  }
  return hits;
}

// Functions as the database has them now (#447): a function renamed later is no hit, a new one is.
function functionHits() {
  const file = path.join(ROOT, SNAPSHOT);
  if (!existsSync(file)) return [];
  const hits = [];
  readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    const m = /^function \| (\w+)\(/.exec(line);
    if (m && BANNED_PART.test(m[1]) && !LEGACY_FUNCTIONS.has(m[1]))
      hits.push({ file: SNAPSHOT, line: i + 1, text: `function ${m[1]}` });
  });
  return hits;
}

export default {
  id: 'no-customer-industry-naming',
  why: 'A schema named after the first customer cannot be sold to the second.',
  run: (files) => [...migrationHits(files), ...functionHits()],
};
