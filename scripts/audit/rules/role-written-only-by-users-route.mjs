import { rel, isCode } from './_shared.mjs';

export default {
  id: 'role-written-only-by-users-route',
  why: 'Role mutations must go through set_user_role so audit_log records the actor and old role, and trg_users_keep_one_admin enforces that at least one admin remains. No file in the API may write role to users directly, and set_user_role may only be called by the admin users route, the first-run bootstrap route and the store provisioning owner step.',
  run: (files) => {
    const hits = [];
    const setRolePat = /\bset_user_role\b/;
    const roleWritePat = /\.from\(\s*['"]users['"]\s*\)[\s\S]{0,300}?\.(?:update|upsert|insert)\s*\(\s*\{[\s\S]{0,300}?\brole\b/;
    for (const { file, text } of files) {
      if (!isCode(file)) continue;
      const r = rel(file);
      if (!r.startsWith('artifacts/api-server/src/')) continue;

      const mayCallSetRole = r === 'artifacts/api-server/src/routes/admin/users.ts'
        || r === 'artifacts/api-server/src/routes/bootstrap.ts' // first admin: the role still goes through set_user_role
        || r === 'artifacts/api-server/src/lib/platform/provision-steps.ts' // first admin of a newly provisioned store
        || r === 'artifacts/api-server/src/lib/store-rpc.ts'; // name list only, no call
      if (!mayCallSetRole) {
        text.split('\n').forEach((line, i) => {
          if (/^\s*(\/\/|\/\*|\*)/.test(line)) return;
          if (setRolePat.test(line)) {
            hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
          }
        });
      }

      let m;
      const re = new RegExp(roleWritePat.source, 'g');
      while ((m = re.exec(text)) !== null) {
        const line = text.slice(0, m.index).split('\n').length;
        hits.push({ file: r, line, text: m[0].replace(/\s+/g, ' ').slice(0, 140) });
      }
    }
    return hits;
  },
};
