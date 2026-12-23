import { History, Pencil, Percent, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { formatAzn } from "@/lib/format-money";
import { useI18n } from "@/lib/i18n/context";
import { formatPct, type PaymentChannel, type TerminalGroup } from "./bank-channels-api";

interface Props {
  group: TerminalGroup;
  busyId: string | null;
  onToggleActive: (channel: PaymentChannel, nextActive: boolean, activeChildCount: number) => void;
  onEditChannel: (channel: PaymentChannel) => void;
  onEditRate: (channel: PaymentChannel) => void;
  onOpenHistory: (channel: PaymentChannel) => void;
  onAddInstallmentForTerminal: (terminalId: string) => void;
}

export function TerminalCard({
  group,
  busyId,
  onToggleActive,
  onEditChannel,
  onEditRate,
  onOpenHistory,
  onAddInstallmentForTerminal,
}: Props) {
  const { t } = useI18n();
  const { terminal, planGroups } = group;
  const activePlansCount = planGroups.reduce((n, g) => n + g.plans.filter((p) => p.active).length, 0);
  const fixedTpl = t("Admin.Money.fixedFeeShort");

  const renderRate = (ch: PaymentChannel) => {
    if (!ch.rate_set || ch.current_pct === null) {
      return <Badge variant="warning" dot>{t("Admin.Money.rateNotSet")}</Badge>;
    }
    return (
      <span className="tabular text-sm font-semibold text-ink">
        {formatPct(ch.current_pct)}
        {ch.current_fixed_fee ? (
          <span className="ml-1.5 text-xs font-normal text-muted-foreground">
            {fixedTpl.replace("{amount}", formatAzn(ch.current_fixed_fee))}
          </span>
        ) : null}
      </span>
    );
  };

  return (
    <article className="space-y-4 rounded-2xl border border-border bg-card p-4 md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-ink [text-wrap:balance]">{terminal.bank_name}</h3>
            {terminal.label !== terminal.bank_name && (
              <span className="text-sm text-muted-foreground">· {terminal.label}</span>
            )}
            <Badge variant={terminal.active ? "success" : "neutral"}>
              {t(terminal.active ? "Admin.Money.channelActive" : "Admin.Money.channelInactive")}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            {t(terminal.refund_returns_commission ? "Admin.Money.refundReturnsYes" : "Admin.Money.refundReturnsNo")}
          </p>
        </div>

        <Switch
          checked={terminal.active}
          disabled={busyId === terminal.id}
          aria-label={`${terminal.bank_name} ${t("Admin.Money.channelActive")}`}
          onCheckedChange={(next) => onToggleActive(terminal, next, activePlansCount)}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/50 px-3.5 py-2.5">
        <div className="min-w-0">{renderRate(terminal)}</div>
        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            variant={terminal.rate_set ? "outline" : "default"}
            size="sm"
            onClick={() => onEditRate(terminal)}
            className="min-h-11 gap-1.5 md:min-h-9"
          >
            <Percent size={14} aria-hidden="true" />
            {t(terminal.rate_set ? "Admin.Money.changeRate" : "Admin.Money.setRate")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenHistory(terminal)}
            className="min-h-11 gap-1.5 md:min-h-9"
          >
            <History size={14} aria-hidden="true" />
            {t("Admin.Money.rateHistory")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onEditChannel(terminal)}
            aria-label={`${t("Admin.Money.editChannel")}: ${terminal.label}`}
            className="min-h-11 gap-1.5 md:min-h-9"
          >
            <Pencil size={14} aria-hidden="true" />
            {t("Admin.Money.editChannel")}
          </Button>
        </div>
      </div>

      <div className="space-y-3 border-t border-border pt-3">
        {planGroups.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("Admin.Money.noPlansOnTerminal")}</p>
        ) : (
          planGroups.map((pg) => (
            <div key={pg.label} className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{pg.label}</p>
              <ul className="divide-y divide-border rounded-xl border border-border">
                {pg.plans.map((plan) => (
                  <li key={plan.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="tabular text-sm font-semibold text-ink">
                          {plan.term_months} {t("Admin.Money.monthsShort")}
                        </span>
                        {renderRate(plan)}
                        {plan.markup_pct > 0 && (
                          <Badge variant="info">
                            {t("Admin.Money.markupBadge").replace("{pct}", String(plan.markup_pct))}
                          </Badge>
                        )}
                        {!plan.active && (
                          <Badge variant="neutral">{t("Admin.Money.channelInactive")}</Badge>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        variant={plan.rate_set ? "outline" : "default"}
                        size="sm"
                        onClick={() => onEditRate(plan)}
                        className="min-h-11 md:min-h-9"
                      >
                        {t(plan.rate_set ? "Admin.Money.changeRate" : "Admin.Money.setRate")}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => onOpenHistory(plan)}
                        aria-label={`${t("Admin.Money.rateHistory")}: ${plan.label} ${plan.term_months}`}
                        className="min-h-11 md:min-h-9"
                      >
                        <History size={14} aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => onEditChannel(plan)}
                        aria-label={`${t("Admin.Money.editChannel")}: ${plan.label} ${plan.term_months}`}
                        className="min-h-11 md:min-h-9"
                      >
                        <Pencil size={14} aria-hidden="true" />
                      </Button>
                      <Switch
                        checked={plan.active}
                        disabled={busyId === plan.id || (!terminal.active && !plan.active)}
                        aria-label={`${plan.label} ${plan.term_months} ${t("Admin.Money.channelActive")}`}
                        onCheckedChange={(next) => onToggleActive(plan, next, 0)}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}

        {terminal.active && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onAddInstallmentForTerminal(terminal.id)}
            className="min-h-11 gap-1.5 md:min-h-9"
          >
            <Plus size={15} aria-hidden="true" />
            {t("Admin.Money.addPlanToTerminal")}
          </Button>
        )}
      </div>
    </article>
  );
}
