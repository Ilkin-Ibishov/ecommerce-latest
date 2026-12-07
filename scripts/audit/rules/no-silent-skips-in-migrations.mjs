import { existsSync, readFileSync } from 'node:fs';
import { rel, readableSql } from './_shared.mjs';

export default {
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
};
