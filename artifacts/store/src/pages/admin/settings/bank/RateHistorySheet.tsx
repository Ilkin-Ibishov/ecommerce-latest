import { useEffect, useId, useState } from "react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime } from "@/lib/format-date";
import { formatAzn } from "@/lib/format-money";
import { useI18n } from "@/lib/i18n/context";
import type { TranslationKey } from "@/lib/i18n/messages";
import {
  fetchChannelRateHistory,
  formatPct,
  paymentChannelErrorKey,
  type PaymentChannel,
  type PaymentChannelRateRow,
} from "./bank-channels-api";

interface Props {
  channel: PaymentChannel | null;
  onClose: () => void;
  onSetRate: (channel: PaymentChannel) => void;
}

function formatRatePair(pct: number, fixed: number, fixedTemplate: string): string {
  const base = formatPct(pct);
  return fixed > 0 ? `${base} ${fixedTemplate.replace("{amount}", formatAzn(fixed))}` : base;
}

export function RateHistorySheet({ channel, onClose, onSetRate }: Props) {
  const { t } = useI18n();
  const captionId = useId();
  const [items, setItems] = useState<PaymentChannelRateRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorKey, setErrorKey] = useState<TranslationKey | null>(null);

  const channelId = channel?.id ?? null;
  useEffect(() => {
    if (!channelId) return;
    let active = true;
    setLoading(true);
    setErrorKey(null);
    fetchChannelRateHistory(channelId)
      .then((res) => {
        if (active) setItems(res.items ?? []);
      })
      .catch((err) => {
        if (active) setErrorKey(paymentChannelErrorKey(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [channelId]);

  const title = channel
    ? `${t("Admin.Money.historyTitle")} · ${channel.label}${channel.term_months ? ` (${channel.term_months} ${t("Admin.Money.monthsShort")})` : ""}`
    : t("Admin.Money.historyTitle");

  const fixedTpl = t("Admin.Money.fixedFeeShort");

  return (
    <BottomSheet
      open={channel !== null}
      onOpenChange={(open) => { if (!open) onClose(); }}
      title={title}
      footer={
        channel && (
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onClose} className="min-h-11">
              {t("Admin.Common.close")}
            </Button>
            <Button
              type="button"
              onClick={() => {
                const target = channel;
                onClose();
                onSetRate(target);
              }}
              className="min-h-11"
            >
              {t(channel.rate_set ? "Admin.Money.changeRate" : "Admin.Money.setRate")}
            </Button>
          </div>
        )
      }
    >
      {loading ? (
        <div className="space-y-2.5" aria-busy="true">
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
        </div>
      ) : errorKey ? (
        <Notice tone="danger">{t(errorKey)}</Notice>
      ) : items.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">{t("Admin.Money.historyEmpty")}</p>
      ) : (
        <div tabIndex={0} role="region" aria-labelledby={captionId} className="overflow-x-auto">
          <table className="admin-cards w-full text-sm">
            <caption id={captionId} className="sr-only">{title}</caption>
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th scope="col" className="py-2 pr-3">{t("Admin.Money.historyColDate")}</th>
                <th scope="col" className="py-2 pr-3">{t("Admin.Money.historyColChange")}</th>
                <th scope="col" className="py-2">{t("Admin.Money.historyColBy")}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((row) => {
                const nextText = formatRatePair(row.pct, row.fixed_fee, fixedTpl);
                const changeText =
                  row.prev_pct === null
                    ? `${t("Admin.Money.historyInitialRate")}: ${nextText}`
                    : `${formatRatePair(row.prev_pct, row.prev_fixed_fee ?? 0, fixedTpl)} → ${nextText}`;
                return (
                  <tr key={row.id} className="border-b border-border">
                    <td data-label={t("Admin.Money.historyColDate")} className="py-2.5 pr-3 tabular text-muted-foreground">
                      {formatDateTime(row.created_at)}
                    </td>
                    <td data-label={t("Admin.Money.historyColChange")} className="py-2.5 pr-3 tabular font-medium text-ink">
                      {changeText}
                    </td>
                    <td data-label={t("Admin.Money.historyColBy")} className="py-2.5 text-muted-foreground">
                      {row.actor_name || t("Admin.Money.historyUnknownActor")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </BottomSheet>
  );
}
