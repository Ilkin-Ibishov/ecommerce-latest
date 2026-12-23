import { Notice } from "@/components/ui/notice";
import { formatAzn } from "@/lib/format-money";
import { useI18n } from "@/lib/i18n/context";
import {
  buildCustomerSentence,
  groupInstallmentCards,
  installmentEligibility,
  type TillChannel,
} from "./payment-channels-till";
import { TerminalSelector } from "./TerminalSelector";
import type { CartLine } from "./types";

export type RemainderMethod = "cash" | "card" | "card_to_card";

interface Props {
  mode: "card" | "installment";
  lines: CartLine[];
  nets: number[];
  saleTotal: number;
  terminals: TillChannel[];
  plans: TillChannel[];
  terminalId: string | null;
  lastTerminalId: string | null;
  onSelectTerminal: (id: string) => void;
  cardLabel: string | null;
  onSelectCardLabel: (label: string) => void;
  installmentChannelId: string | null;
  onSelectPlan: (channelId: string) => void;
  markupAmount: number;
  quotePending?: boolean;
  remainderMethod: RemainderMethod;
  onRemainderMethod: (method: RemainderMethod) => void;
  disabled?: boolean;
}

export function TillChannelPicker(p: Props) {
  const { t } = useI18n();
  const cardGroups = groupInstallmentCards(p.plans, p.terminalId);
  const selectedGroup = cardGroups.find((g) => g.label === p.cardLabel) ?? cardGroups[0] ?? null;
  const selectedPlan = selectedGroup?.plans.find((pl) => pl.id === p.installmentChannelId) ?? null;

  const elig =
    p.mode === "installment" && selectedPlan?.term_months
      ? installmentEligibility(p.lines, p.nets, selectedPlan.term_months)
      : null;
  const principalAzn = elig ? elig.eligibleCents / 100 : 0;
  const remainingAzn = elig ? Math.max(0, Math.round(p.saleTotal * 100) - elig.eligibleCents) / 100 : 0;
  const planTotalAzn = Math.round((principalAzn + p.markupAmount) * 100) / 100;

  if (p.mode === "card") {
    return (
      <div className="space-y-2.5">
        <TerminalSelector
          terminals={p.terminals}
          terminalId={p.terminalId}
          lastTerminalId={p.lastTerminalId}
          onSelectTerminal={p.onSelectTerminal}
          disabled={p.disabled}
        />
        <div className="rounded-xl bg-background px-3.5 py-3 text-center">
          <p className="text-xs text-muted-foreground">{t("Admin.Counter.typeOnTerminal")}</p>
          <p className="tabular text-xl font-semibold text-ink">{formatAzn(p.saleTotal)}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <TerminalSelector
        terminals={p.terminals}
        terminalId={p.terminalId}
        lastTerminalId={p.lastTerminalId}
        onSelectTerminal={p.onSelectTerminal}
        disabled={p.disabled}
      />

      {cardGroups.length === 0 ? (
        <Notice tone="info">{t("Admin.Counter.installmentNoPlans")}</Notice>
      ) : (
        <>
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">{t("Admin.Counter.installmentCardLabel")}</p>
            <div className="flex flex-wrap gap-1.5">
              {cardGroups.map((g) => (
                <button
                  key={g.label}
                  type="button"
                  disabled={p.disabled}
                  aria-pressed={selectedGroup?.label === g.label}
                  onClick={() => p.onSelectCardLabel(g.label)}
                  className={`d-press min-h-11 rounded-xl border px-3 text-sm font-medium ${
                    selectedGroup?.label === g.label ? "border-2 border-foreground bg-background text-ink" : "border-border bg-background/70 text-muted-foreground"
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
          </div>

          {selectedGroup && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">{t("Admin.Counter.installmentTermLabel")}</p>
              <div className="flex flex-wrap gap-1.5">
                {selectedGroup.plans.map((pl) => {
                  const tm = pl.term_months ?? 0;
                  const te = installmentEligibility(p.lines, p.nets, tm);
                  const blocked = p.lines.length > 0 && te.eligibleCents <= 0;
                  const active = selectedPlan?.id === pl.id;
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      disabled={p.disabled || blocked}
                      aria-pressed={active}
                      onClick={() => p.onSelectPlan(pl.id)}
                      className={`d-press min-h-11 rounded-xl border px-3 text-sm font-semibold tabular-nums disabled:opacity-45 ${
                        active ? "border-2 border-foreground bg-background text-ink" : "border-border bg-background/70 text-ink"
                      }`}
                    >
                      {t("Admin.Counter.installmentMonthsOption").replace("{months}", String(tm))}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {elig && elig.ineligibleTitles.length > 0 && remainingAzn > 0 && (
            <Notice tone="warning">
              <div className="space-y-1.5 text-xs">
                <p>
                  {t("Admin.Counter.installmentExcludedNotice")
                    .replace("{items}", elig.ineligibleTitles.join(", "))
                    .replace("{amount}", formatAzn(remainingAzn))}
                </p>
                <p className="font-medium text-ink">{buildCustomerSentence(t, elig.ineligibleTitles, remainingAzn)}</p>
              </div>
            </Notice>
          )}

          {selectedPlan && elig && elig.eligibleCents > 0 && (
            <div className="space-y-2 rounded-xl bg-background p-3.5 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("Admin.Counter.installmentCoveredTotal")}</span>
                <span className="tabular font-medium text-ink">{formatAzn(principalAzn)}</span>
              </div>
              {p.markupAmount > 0 && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("Admin.Counter.installmentMarkupLabel")}</span>
                  <span className="tabular font-medium text-ink">+{formatAzn(p.markupAmount)}</span>
                </div>
              )}
              <div className="border-t border-border pt-2 text-center">
                <p className="text-xs text-muted-foreground">{t("Admin.Counter.typeOnTerminal")}</p>
                <p className="tabular text-xl font-semibold text-ink">
                  {p.quotePending ? "…" : formatAzn(planTotalAzn)}
                </p>
              </div>
              {remainingAzn > 0 && (
                <div className="space-y-1.5 border-t border-border pt-2">
                  <p className="flex justify-between text-xs font-medium">
                    <span className="text-muted-foreground">{t("Admin.Counter.installmentRemainderLabel")}</span>
                    <span className="tabular text-ink">{formatAzn(remainingAzn)}</span>
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(["cash", "card", "card_to_card"] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        disabled={p.disabled}
                        aria-pressed={p.remainderMethod === m}
                        onClick={() => p.onRemainderMethod(m)}
                        className={`d-press min-h-10 rounded-lg border px-2 text-xs font-medium ${
                          p.remainderMethod === m ? "border-2 border-foreground bg-muted text-ink" : "border-border text-muted-foreground"
                        }`}
                      >
                        {t(m === "cash" ? "Admin.Counter.paymentCash" : m === "card" ? "Admin.Counter.paymentCard" : "Admin.Counter.paymentCardToCard")}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
