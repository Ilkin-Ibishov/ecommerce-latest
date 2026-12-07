import { rel, isCode } from './_shared.mjs';

export default {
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
};
