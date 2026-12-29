import { rel, isCode } from './_shared.mjs';

export default {
  id: 'admin-client-allow-list',
  why: 'getAdminSupabase() is the service-role client and bypasses RLS, so a route that uses it directly reads and writes every store. Routes must use the store-scoped handle (req.admin / storeDb(req)); only the files listed here may call getAdminSupabase(). Each route-group PR of the T3 API scoping shrinks the baseline (docs/design-notes/t3-api-store-scoping.md).',
  run: (files) => {
    const hits = [];
    const allowed = [
      'artifacts/api-server/src/lib/supabase.ts',
      'artifacts/api-server/src/lib/store-db.ts',
      'artifacts/api-server/src/lib/control-plane-supabase.ts',
      'artifacts/api-server/src/lib/startup-checks.ts', // SEC-006 startup probe, shared by the Node and Worker entries
      'artifacts/api-server/src/middlewares/storeContext.ts',
      'artifacts/api-server/src/middlewares/requireAdmin.ts',
      'artifacts/api-server/src/middlewares/requireTeam.ts', // #538 team guard: wraps the client in createStoreDb(storeIdOf(req)) like requireAdmin
      'artifacts/api-server/src/middlewares/requireCourier.ts',
      'artifacts/api-server/src/middlewares/requireUser.ts',
      'artifacts/api-server/src/routes/store-by-host.ts',
      'artifacts/api-server/src/lib/object-storage.ts', // storage fallback only, no table queries; paths start with the store id
      'artifacts/api-server/src/lib/request-store.ts', // store_domains host lookup (sign-in store)
      'artifacts/api-server/src/lib/otp.ts', // every query and RPC takes the store id as a parameter (store-keyed OTP)
      'artifacts/api-server/src/lib/notifications.ts', // store id is passed in or derived from the order; inserts stamp store_id
      'artifacts/api-server/src/routes/auth.ts', // sign-in runs before a user exists: store id comes from the resolved host, every query filters or stamps it
      'artifacts/api-server/src/lib/auth-session.ts', // moved out of routes/auth.ts: sign-in runs before a user exists, every query filters or stamps the host's store id
      'artifacts/api-server/src/lib/auth-security.ts', // server-only password, throttle and audit tables: every query filters or stamps an explicit store id
      'artifacts/api-server/src/lib/ip-block.ts', // IP block RPCs run before a user exists: they take the IP and stamp the request's store id
      'artifacts/api-server/src/routes/seo.ts', // host to store lookup, then every query filters by that store id
      'artifacts/api-server/src/lib/store-origins.ts', // store_domains lookup for CORS
      'artifacts/api-server/src/lib/messaging-credentials.ts', // server-only table: store_api has no grants on messaging_credentials
      'artifacts/api-server/src/lib/whatsapp.ts', // reads the sending store's name and phone by explicit store_id
      'artifacts/api-server/src/routes/public-signup.ts', // creates stores: platform route, no store context
      'artifacts/api-server/src/routes/store-metrics.ts',
      'artifacts/api-server/src/lib/store-hooks/quota-io.ts',
      'artifacts/api-server/src/lib/rbac-catalog.ts', // #542: reads only the global read-only role catalog (permissions, role_templates, role_template_permissions); no store_id, no store data
    ];
    for (const { file, text } of files) {
      if (!isCode(file)) continue;
      const r = rel(file);
      if (!r.startsWith('artifacts/api-server/src/') || r.includes('/__tests__/')) continue;
      if (allowed.includes(r) || r.startsWith('artifacts/api-server/src/lib/platform/') || r.startsWith('artifacts/api-server/src/routes/platform/')) continue;
      text.split('\n').forEach((line, i) => {
        if (/^\s*(\/\/|\/\*|\*)/.test(line)) return;
        if (/\bgetAdminSupabase\s*\(/.test(line)) hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
      });
    }
    return hits;
  },
};
