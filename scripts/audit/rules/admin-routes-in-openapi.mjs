import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { ROOT, rel } from './_shared.mjs';

// Every admin route must be listed in lib/api-spec/openapi.yaml (issue #139). The spec drives the
// generated hooks and Zod schemas, so an undocumented route is a contract the frontend cannot check.
const SPEC = path.join(ROOT, 'lib/api-spec/openapi.yaml');
const ROUTE_DIR = 'artifacts/api-server/src/routes/admin/';
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

function specOperations(text) {
  const ops = new Map();
  let current = null;
  for (const line of text.split('\n')) {
    const p = /^  (\/[^:\s]+):\s*$/.exec(line);
    if (p) { current = p[1]; if (!ops.has(current)) ops.set(current, new Set()); continue; }
    const m = /^    (get|post|put|patch|delete):\s*$/.exec(line);
    if (m && current) ops.get(current).add(m[1]);
  }
  return ops;
}

export default {
  id: 'admin-routes-in-openapi',
  why: 'Every /admin route is documented in lib/api-spec/openapi.yaml, so the generated client and Zod schemas match the server (issue #139).',
  run: (files) => {
    if (!existsSync(SPEC)) return [];
    const ops = specOperations(readFileSync(SPEC, 'utf8'));
    const hits = [];
    const re = /router\.(get|post|put|patch|delete)\(\s*(\[[^\]]*\]|"[^"]*")/g;
    for (const { file, text } of files) {
      const r = rel(file);
      if (!r.startsWith(ROUTE_DIR) || !/\.(ts|mjs|js)$/.test(r)) continue;
      let m;
      re.lastIndex = 0;
      while ((m = re.exec(text)) !== null) {
        const method = m[1];
        const line = text.slice(0, m.index).split('\n').length;
        const paths = [...m[2].matchAll(/"(\/admin\/[^"]*)"/g)].map((x) => x[1]);
        for (const p of paths) {
          const spec = p.replace(/:(\w+)/g, '{$1}');
          if (!METHODS.includes(method) || !ops.get(spec)?.has(method)) {
            hits.push({ file: r, line, text: `${method.toUpperCase()} ${p} is not in openapi.yaml` });
          }
        }
      }
    }
    return hits;
  },
};
