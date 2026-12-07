import { rel, isSql } from './_shared.mjs';

export default {
  id: 'post-counter-sale-writes-payments',
  why: 'post_counter_sale must record settlement rows atomically. The last migration defining it must insert into counter_sale_payments so later CREATE OR REPLACE statements do not drop payments.',
  run: (files) => {
    const migs = files
      .filter(({ file }) => isSql(file) && /^supabase\/migrations\//.test(rel(file)))
      .sort((a, b) => rel(a.file).localeCompare(rel(b.file)));

    let lastDefiningFile = null;
    let lastFileText = null;

    for (const { file, text } of migs) {
      if (/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?post_counter_sale\b/i.test(text)) {
        lastDefiningFile = rel(file);
        lastFileText = text;
      }
    }

    if (!lastDefiningFile) return [];

    const clean = lastFileText.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    const writesPayments = /INSERT\s+INTO\s+(?:public\.)?counter_sale_payments\b/i.test(clean);

    if (!writesPayments) {
      return [{
        file: lastDefiningFile,
        line: 0,
        text: `Last migration defining post_counter_sale ("${lastDefiningFile}") does not insert into counter_sale_payments`,
      }];
    }

    return [];
  },
};
