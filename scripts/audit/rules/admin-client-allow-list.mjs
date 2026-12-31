import { rel, isCode } from './_shared.mjs';

export default {
  id: 'admin-client-allow-list',
  why: 'getAdminSupabase(scope) is the service-role client and bypasses RLS, so a route that uses it directly reads every store. Routes must use the store-scoped handle (req.admin / storeDb(req)); only the files listed here may call getAdminSupabase(). Every call names its scope (#367): a store id, or PLATFORM_SCOPE, which sends no store and is allowed only in the platform list below (docs/archive/design-notes/service-role-fail-closed.md).',
  run: (files) => {
    const hits = [];
    const allowed = [
      'artifacts/api-server/src/lib/supabase.ts',
      'artifacts/api-server/src/lib/store-db.ts',
      'artifacts/api-server/src/lib/control-plane-supabase.ts',
      'artifacts/api-server/src/index.ts',
      'artifacts/api-server/src/middlewares/storeContext.ts',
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
      'artifacts/api-server/src/scripts/migrate-storage-to-r2.ts', // one-off R2 backfill run by hand: reads every store, updates each row under its store
      'artifacts/api-server/src/lib/rbac-catalog.ts', // #542: reads only the global read-only role catalog (permissions, role_templates, role_template_permissions); no store_id, no store data
    ];
    // #367: the only files that may ask for a client with no store (host lookups, auth-only calls, cross-store reads
    // and platform writes to tables without a store guard). Everything else names the store it works in.
    const platformAllowed = [
      'artifacts/api-server/src/index.ts', // boot probe
      'artifacts/api-server/src/middlewares/storeContext.ts', // host to store lookup
      'artifacts/api-server/src/middlewares/requireUser.ts', // does this user belong to another store
      'artifacts/api-server/src/lib/request-store.ts', // host to store lookup (sign-in store)
      'artifacts/api-server/src/lib/store-origins.ts', // every verified host, for CORS
      'artifacts/api-server/src/lib/auth-session.ts', // Auth Admin calls only
      'artifacts/api-server/src/lib/auth-security.ts', // revoke_user_sessions works on auth.sessions
      'artifacts/api-server/src/lib/ip-block.ts', // auth_ip_blocked looks an IP up in every store
      'artifacts/api-server/src/lib/object-storage.ts', // storage only
      'artifacts/api-server/src/routes/seo.ts', // host to store lookup
      'artifacts/api-server/src/routes/store-by-host.ts', // host to store lookup
      'artifacts/api-server/src/routes/store-metrics.ts', // does this store exist
      'artifacts/api-server/src/routes/public-signup.ts', // stores, store_domains, store_signups
      'artifacts/api-server/src/scripts/migrate-storage-to-r2.ts', // reads and storage only; updates use the row's store
      // #904: one line per platform file, so a new platform file that writes a guarded table without a store is caught.
      'artifacts/api-server/src/lib/platform/own-domain.ts', // store_domains across stores (control plane)
      'artifacts/api-server/src/lib/platform/plan-io.ts', // invoice list across stores
      'artifacts/api-server/src/lib/platform/plan-invoices.ts', // cross-store reads: lists, names, which store an invoice is in
      'artifacts/api-server/src/lib/platform/shared-status.ts', // stores.status of the shared store
      'artifacts/api-server/src/routes/platform/store-domains.ts', // store_domains across stores
      'artifacts/api-server/src/routes/platform/trials-expire-due.ts', // stores whose trial ran out
    ];
    // Only these two files may define or rename the platform scope; an alias or re-export elsewhere would hide it.
    const scopeHome = (r) => r === 'artifacts/api-server/src/lib/supabase.ts' || r === 'artifacts/api-server/src/lib/service-scope.ts';
    const isPlatformDir = (r) => r.startsWith('artifacts/api-server/src/lib/platform/') || r.startsWith('artifacts/api-server/src/routes/platform/');
    const code = (line) => !/^\s*(\/\/|\/\*|\*)/.test(line);
    for (const { file, text } of files) {
      if (!isCode(file)) continue;
      const r = rel(file);
      if (!r.startsWith('artifacts/api-server/src/') || r.includes('/__tests__/')) continue;
      const lines = text.split('\n');
      lines.forEach((line, i) => {
        if (!code(line)) return;
        const at = { file: r, line: i + 1, text: line.trim().slice(0, 140) };
        if (/\bgetAdminSupabase\s*\(\s*\)/.test(line)) hits.push({ ...at, text: `no scope: ${at.text}` });
        // A service-role client built by hand skips both rules above (#367 review).
        if (r !== 'artifacts/api-server/src/lib/supabase.ts' && /config\.supabase\b/.test(line) && /\bserviceKey\b/.test(line)) {
          hits.push({ ...at, text: `service key outside lib/supabase.ts: ${at.text}` });
        }
        if (!scopeHome(r) && /\bPLATFORM_SCOPE\s+as\b|\bexport\b[^;]*\bPLATFORM_SCOPE\b|\bexport\s*\*[^;]*\bfrom\s*['"][^'"]*service-scope(?:\.[cm]?[jt]s)?['"]/.test(line)) {
          hits.push({ ...at, text: `platform scope alias or re-export: ${at.text}` });
        } else if (!scopeHome(r) && /\bPLATFORM_SCOPE\b/.test(line) && !/^\s*import\b/.test(line)
          && !platformAllowed.includes(r)) hits.push({ ...at, text: `platform scope: ${at.text}` });
      });
      if (allowed.includes(r) || isPlatformDir(r)) continue;
      lines.forEach((line, i) => {
        if (!code(line)) return;
        if (/\bgetAdminSupabase\s*\(/.test(line)) hits.push({ file: r, line: i + 1, text: line.trim().slice(0, 140) });
      });
    }
    return hits;
  },
};
