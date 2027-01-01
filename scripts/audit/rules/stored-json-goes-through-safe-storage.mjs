import { rel, isCode } from './_shared.mjs';

const SKIP = [
  /\/safe-storage\.ts$/,
  /\/__tests__\/|\.test\.tsx?$/,
  // The admin product draft, which checks what it parsed.
  /\/pages\/admin\/product-form\/product-draft\.ts$/,
];

export default {
  id: 'stored-json-goes-through-safe-storage',
  why: 'A stored shape from an older build must not crash the page until the user clears the browser; parse it with readStored() from lib/safe-storage.ts, which validates and removes what does not fit.',
  run: (files) => {
    const hits = [];
    for (const { file, text } of files) {
      if (!isCode(file)) continue;
      const r = rel(file);
      if (!r.startsWith('artifacts/store/src/') || SKIP.some((s) => s.test(r))) continue;
      if (!/(local|session)Storage\??\.getItem\(/.test(text)) continue;
      text.split('\n').forEach((line, i) => {
        if (/^\s*(\/\/|\/\*|\*)/.test(line) || !line.includes('JSON.parse(')) return;
        hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
      });
    }
    return hits;
  },
};
