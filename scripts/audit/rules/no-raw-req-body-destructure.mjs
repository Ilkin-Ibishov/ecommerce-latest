import { rel, isCode } from './_shared.mjs';

export default {
  id: 'no-raw-req-body-destructure',
  why: 'Every API route must validate req.body with a Zod schema (generated from the OpenAPI spec where one exists) before reading any field (API-010).',
  run: (files) => {
    const hits = [];
    for (const { file, text } of files) {
      if (!isCode(file)) continue;
      const r = rel(file);
      if (!r.startsWith('artifacts/api-server/src/routes/')) continue;
      text.split('\n').forEach((line, i) => {
        if (/^\s*(\/\/|\/\*|\*)/.test(line)) return;
        if (!/\breq\.body\b/.test(line)) return;
        if (/\.safeParse\(\s*req\.body(?:\s*\?\?\s*\{\})?\s*\)/.test(line)) return;
        hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
      });
    }
    return hits;
  },
};
