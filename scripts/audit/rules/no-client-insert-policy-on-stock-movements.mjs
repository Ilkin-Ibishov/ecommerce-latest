import { rel, isSql } from './_shared.mjs';

export default {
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
};
