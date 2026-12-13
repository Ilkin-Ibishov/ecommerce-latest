import { rel, isCode, isSql } from './_shared.mjs';

export default {
  id: 'on-hand-repair-setting-isolation',
  why: 'inventory.allow_on_hand_repair bypasses the on_hand guard and must be set only in the repair migration.',
  run: (files) => {
    const ALLOWED = new Set([
      'supabase/migrations/20261104110000_m2a_functions_triggers.sql',
      'supabase/migrations/20261130061537_remote_schema.sql', // the squashed baseline holds the same function
      'supabase/migrations/20261130070100_restore_on_hand_repair_guard.sql', // the guard reads the setting
      'supabase/migrations/20261213210430_cost_replay_repair_only.sql', // S3 re-creates rebuild_on_hand, the repair function
      'scripts/audit/rules/on-hand-repair-setting-isolation.mjs',
    ]);
    const pat = /inventory\.allow_on_hand_repair/;
    const hits = [];
    for (const { file, text } of files) {
      if (!isCode(file) && !isSql(file)) continue;
      const r = rel(file);
      if (ALLOWED.has(r)) continue;
      text.split('\n').forEach((line, i) => {
        if (pat.test(line)) {
          hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
        }
      });
    }
    return hits;
  },
};
