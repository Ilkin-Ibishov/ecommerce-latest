import { rel, isCode } from './_shared.mjs';

const TARGET_PREFIX = 'artifacts/api-server/src/';

/**
 * Finds the matching closing `)` for a call starting at `openParenIdx`, skipping strings and comments.
 */
function callSlice(text, openParenIdx) {
  let depth = 1;
  let i = openParenIdx + 1;
  let quote = '';
  while (i < text.length && depth > 0) {
    const ch = text[i];
    const next = text[i + 1];
    if (quote) {
      if (ch === '\\') { i += 2; continue; }
      if (ch === quote) quote = '';
      i += 1;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      i += 1;
      continue;
    }
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    i += 1;
  }
  return text.slice(openParenIdx, i);
}

/**
 * Names in this file that hold a fetch function: a parameter or const typed `typeof fetch` / `Fetch` /
 * `FetchLike`, or defaulted / initialised to `fetch` / `globalThis.fetch`. Per-file, so an unrelated `f` is ignored.
 */
function injectedFetchNames(text) {
  const names = new Set();
  const typedRe = /(\w+)\s*\??\s*:\s*(?:typeof\s+fetch|Fetch|FetchLike)\b/g;
  const defaultRe = /(?:\b(?:const|let)\s+)?(\w+)\s*(?::[^=;\n,()]*)?=\s*(?:globalThis\.)?fetch\b(?!\s*\()/g;
  for (const m of text.matchAll(typedRe)) names.add(m[1]);
  for (const m of text.matchAll(defaultRe)) names.add(m[1]);
  return names;
}

export default {
  id: 'no-unbounded-fetch',
  why: 'Every outbound fetch() in artifacts/api-server/src must pass a signal (e.g. AbortSignal.timeout(8_000)) so a hung upstream cannot tie up request workers forever (#738 REL-01). Injected fetch functions (f, fetchFn, fetchImpl) count too.',
  run: (files) => {
    const hits = [];
    for (const { file, text } of files) {
      const r = rel(file);
      if (!r.startsWith(TARGET_PREFIX) || !isCode(file)) continue;
      const names = ['fetch', ...injectedFetchNames(text)];
      const callRe = new RegExp(`(?<![.\\w$])(${names.join('|')})\\s*\\(`, 'g');
      for (const m of text.matchAll(callRe)) {
        const before = text.slice(Math.max(0, m.index - 20), m.index);
        if (/\b(?:typeof|function)\s+$/.test(before)) continue;
        const lineStart = text.lastIndexOf('\n', m.index) + 1;
        const prefixOnLine = text.slice(lineStart, m.index);
        if (prefixOnLine.includes('//')) continue;
        const openIdx = text.indexOf('(', m.index);
        const args = callSlice(text, openIdx);
        if (!/\bsignal\s*:/.test(args)) {
          const line = text.slice(0, m.index).split('\n').length;
          hits.push({ file: r, line, text: text.split('\n')[line - 1]?.trim().slice(0, 140) ?? `${m[1]}()` });
        }
      }
    }
    return hits;
  },
};
