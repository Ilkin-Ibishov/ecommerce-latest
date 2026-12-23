import type { TranslationKey } from "@/lib/i18n/messages";
import type { ChannelKind, InstallmentTermDraft, PaymentChannel, TerminalGroup } from "./bank-channels-api";

const DEC2 = /^\d+([.,]\d{1,2})?$/;
const WHOLE = /^\d+$/;

export function parseDecimal2(raw: string): number | null {
  const s = raw.trim();
  if (s === "" || !DEC2.test(s)) return null;
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

export function parseWholeInt(raw: string): number | null {
  const s = raw.trim();
  if (s === "" || !WHOLE.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : null;
}

export function formatPct(pct: number): string {
  return `${Number(pct).toFixed(2).replace(/\.00$/, "")}%`;
}

export function validateRateInputs(
  pctRaw: string,
  fixedRaw: string,
  kind: ChannelKind,
  allowEmptyPct: boolean,
): { pct?: TranslationKey; fixed?: TranslationKey; parsedPct: number | null; parsedFixed: number } {
  const maxPct = kind === "pos" ? 10 : 30;
  const pctErrKey: TranslationKey = kind === "pos" ? "Admin.Money.errRate" : "Admin.Money.errPctInstallment";
  const pctBlank = pctRaw.trim() === "";
  const fixedBlank = fixedRaw.trim() === "";

  let parsedFixed = 0;
  let fixed: TranslationKey | undefined;
  if (!fixedBlank) {
    const f = parseDecimal2(fixedRaw);
    if (f === null || f < 0 || f > 100) fixed = "Admin.Money.errFixedFee";
    else parsedFixed = f;
  }

  if (pctBlank) {
    if (!allowEmptyPct) return { pct: pctErrKey, fixed, parsedPct: null, parsedFixed };
    if (!fixed && parsedFixed > 0) fixed = "Admin.Money.errFixedRequiresPct";
    return { fixed, parsedPct: null, parsedFixed };
  }

  const p = parseDecimal2(pctRaw);
  if (p === null || p < 0 || p > maxPct) {
    return { pct: pctErrKey, fixed, parsedPct: null, parsedFixed };
  }
  return { fixed, parsedPct: p, parsedFixed };
}

export function validateInstallmentRows(
  rows: InstallmentTermDraft[],
): Record<string, { term?: TranslationKey; pct?: TranslationKey; fixed?: TranslationKey; markup?: TranslationKey }> {
  const errors: Record<string, { term?: TranslationKey; pct?: TranslationKey; fixed?: TranslationKey; markup?: TranslationKey }> = {};
  const seen = new Set<number>();

  for (const row of rows) {
    const err: { term?: TranslationKey; pct?: TranslationKey; fixed?: TranslationKey; markup?: TranslationKey } = {};
    const term = parseWholeInt(row.term_months);
    if (term === null || term < 1 || term > 36) err.term = "Admin.Money.errTermMonths";
    else if (seen.has(term)) err.term = "Admin.Money.errDuplicateTerm";
    else seen.add(term);

    const rateCheck = validateRateInputs(row.pct, row.fixed_fee, "installment", true);
    if (rateCheck.pct) err.pct = rateCheck.pct;
    if (rateCheck.fixed) err.fixed = rateCheck.fixed;

    if (row.markup_pct.trim() !== "") {
      const m = parseDecimal2(row.markup_pct);
      if (m === null || m < 0 || m > 50) err.markup = "Admin.Money.errMarkup";
    }

    if (err.term || err.pct || err.fixed || err.markup) errors[row.key] = err;
  }
  return errors;
}

export function groupChannelsByTerminal(channels: PaymentChannel[]): TerminalGroup[] {
  const terminals = channels.filter((c) => c.kind === "pos");
  const installments = channels.filter((c) => c.kind === "installment");
  return terminals.map((terminal) => {
    const linked = installments
      .filter((p) => p.pos_channel_id === terminal.id)
      .sort((a, b) => a.label.localeCompare(b.label) || (a.term_months ?? 0) - (b.term_months ?? 0));
    const byLabel = new Map<string, PaymentChannel[]>();
    for (const plan of linked) {
      const list = byLabel.get(plan.label) ?? [];
      list.push(plan);
      byLabel.set(plan.label, list);
    }
    return {
      terminal,
      planGroups: [...byLabel.entries()].map(([label, plans]) => ({ label, plans })),
    };
  });
}
