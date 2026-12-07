import { rel, isCode } from './_shared.mjs';

export default {
  id: 'delivery-fee-single-source',
  why: 'No numeric literal assigned to a delivery identifier under store/src; no digit under a deliver dictionary key; quoteDelivery and orderTotal defined only in lib/order-pricing.',
  run: (files) => {
    const hits = [];
    const assignLiteralPat = /\b([a-zA-Z0-9_]*delivery[a-zA-Z0-9_]*)\s*(?::\s*number\s*)?=\s*\d+(?:\.\d+)?\b/i;

    for (const { file, text } of files) {
      if (!isCode(file)) continue;
      const r = rel(file);

      // 1. In artifacts/store/src (excluding tests): no numeric literal assigned to an identifier containing 'delivery'
      if (r.startsWith('artifacts/store/src/')) {
        if (!/\/__tests__\//.test(r) && !/\.(test|spec)\.tsx?$/.test(r)) {
          text.split('\n').forEach((line, i) => {
            if (/^\s*(\/\/|\/\*|\*)/.test(line)) return;
            if (assignLiteralPat.test(line)) {
              hits.push({ file: r, line: i + 1, text: `Numeric literal assigned to delivery identifier: ${line.trim().slice(0, 120)}` });
            }
          });
        }
      }

      // 2. Dictionary strings under deliver keys cannot hold digits (except estimatedDelivery)
      if (r.startsWith('artifacts/store/src/lib/i18n/messages/')) {
        text.split('\n').forEach((line, i) => {
          const m = /^\s*([a-zA-Z0-9_]+)\s*:\s*["'`]/.exec(line);
          if (m) {
            const k = m[1];
            if (/deliver/i.test(k) && k !== 'estimatedDelivery' && /\d/.test(line)) {
              hits.push({ file: r, line: i + 1, text: `Digit found under deliver key "${k}": ${line.trim().slice(0, 120)}` });
            }
          }
        });
      }

      // 3. quoteDelivery and orderTotal defined only in lib/order-pricing
      if (r.startsWith('artifacts/')) {
        if (/(?:function\s+quoteDelivery\b|const\s+quoteDelivery\s*=)/.test(text)) {
          hits.push({ file: r, line: 0, text: `quoteDelivery defined outside lib/order-pricing in ${r}` });
        }
        if (/(?:function\s+orderTotal\b|const\s+orderTotal\s*=)/.test(text)) {
          hits.push({ file: r, line: 0, text: `orderTotal defined outside lib/order-pricing in ${r}` });
        }
      }
    }
    return hits;
  },
};
