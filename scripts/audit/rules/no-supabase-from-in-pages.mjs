import { rel, isCode } from './_shared.mjs';

export default {
  id: 'no-supabase-from-in-pages',
  why: 'Data access goes through lib/queries or the API client, not supabase.from() inside pages (audit D6, issue #153).',
  run: (files) => {
    const hits = [];
    for (const { file, text } of files) {
      if (!isCode(file)) continue;
      const r = rel(file);
      if (!r.startsWith('artifacts/store/src/pages/')) continue;
      text.split('\n').forEach((line, i) => {
        if (/^\s*(\/\/|\/\*|\*)/.test(line)) return;
        if (!/\.from\(\s*["'`]/.test(line)) return;
        hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
      });
    }
    return hits;
  },
};
