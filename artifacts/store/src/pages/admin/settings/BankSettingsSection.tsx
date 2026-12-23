import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n/context";
import {
  fetchPaymentChannels,
  groupChannelsByTerminal,
  paymentChannelErrorKey,
  updatePaymentChannel,
  type PaymentChannel,
} from "./bank/bank-channels-api";
import { InstallmentDefaultCard } from "./bank/InstallmentDefaultCard";
import { InstallmentPlanSheet } from "./bank/InstallmentPlanSheet";
import { PosTerminalSheet } from "./bank/PosTerminalSheet";
import { RateEditorSheet } from "./bank/RateEditorSheet";
import { RateHistorySheet } from "./bank/RateHistorySheet";
import { TerminalCard } from "./bank/TerminalCard";

// #407 PR 3 (docs/design-notes/bank-commission-407.md §7): POS terminals, installment plans grouped under their
// terminal, U1 multi-term form, append-only rate history, and store default installment limit.
export default function BankSettingsSection() {
  const { t } = useI18n();
  const headingId = useId();
  const [channels, setChannels] = useState<PaymentChannel[] | null>(null);
  const [isOwner, setIsOwner] = useState(true);
  const [installmentDefault, setInstallmentDefault] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  const [posSheet, setPosSheet] = useState<{ open: boolean; editing: PaymentChannel | null }>({ open: false, editing: null });
  const [planSheet, setPlanSheet] = useState<{ open: boolean; editing: PaymentChannel | null; terminalId: string | null }>({
    open: false,
    editing: null,
    terminalId: null,
  });
  const [rateTarget, setRateTarget] = useState<PaymentChannel | null>(null);
  const [historyTarget, setHistoryTarget] = useState<PaymentChannel | null>(null);
  const [deactivateConfirm, setDeactivateConfirm] = useState<{ channel: PaymentChannel; childCount: number } | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const res = await fetchPaymentChannels();
      setIsOwner(Boolean(res.owner));
      setChannels(res.owner ? (res.channels ?? []) : []);
      setInstallmentDefault(res.owner ? (res.installment_default_months ?? null) : null);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const groups = useMemo(() => groupChannelsByTerminal(channels ?? []), [channels]);
  const terminals = useMemo(() => (channels ?? []).filter((c) => c.kind === "pos"), [channels]);
  const activeTerminals = useMemo(() => terminals.filter((c) => c.active), [terminals]);
  const missingRateCount = useMemo(
    () => (channels ?? []).filter((c) => c.active && !c.rate_set).length,
    [channels],
  );
  const editingPosActivePlans = useMemo(
    () =>
      posSheet.editing
        ? (channels ?? []).filter(
            (c) => c.kind === "installment" && c.pos_channel_id === posSheet.editing!.id && c.active,
          ).length
        : 0,
    [channels, posSheet.editing],
  );

  const handleSaved = (text: string) => {
    setBanner({ tone: "success", text });
    void load();
  };

  const applyToggle = async (channel: PaymentChannel, nextActive: boolean) => {
    setBusyId(channel.id);
    setBanner(null);
    try {
      const res = await updatePaymentChannel(channel.id, { active: nextActive });
      const cascaded = res.deactivated_plans_count ?? 0;
      setBanner({
        tone: "success",
        text:
          cascaded > 0
            ? t("Admin.Money.channelUpdatedWithCascade").replace("{count}", String(cascaded))
            : t("Admin.Money.channelUpdated"),
      });
      await load();
    } catch (err) {
      setBanner({ tone: "danger", text: t(paymentChannelErrorKey(err)) });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleActive = (channel: PaymentChannel, nextActive: boolean, activeChildCount: number) => {
    if (channel.kind === "pos" && !nextActive && activeChildCount > 0) {
      setDeactivateConfirm({ channel, childCount: activeChildCount });
      return;
    }
    void applyToggle(channel, nextActive);
  };

  if (failed) {
    return (
      <Notice
        tone="danger"
        action={
          <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
            {t("Admin.Common.retry")}
          </Button>
        }
      >
        {t("Admin.Money.channelsLoadError")}
      </Notice>
    );
  }

  if (channels === null) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-28 w-full rounded-2xl" />
        <Skeleton className="h-44 w-full rounded-2xl" />
      </div>
    );
  }

  if (!isOwner) {
    return <Notice tone="info">{t("Admin.Money.errNotAllowed")}</Notice>;
  }

  return (
    <section id="bank-settings" aria-labelledby={headingId} className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 id={headingId} className="text-lg font-semibold tracking-[-0.02em] text-ink [text-wrap:balance]">
            {t("Admin.Money.channelsTitle")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("Admin.Money.channelsSubtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            onClick={() => setPosSheet({ open: true, editing: null })}
            className="min-h-11 gap-1.5 md:min-h-10"
          >
            <Plus size={16} aria-hidden="true" />
            {t("Admin.Money.addTerminal")}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={activeTerminals.length === 0}
            onClick={() => setPlanSheet({ open: true, editing: null, terminalId: activeTerminals[0]?.id ?? null })}
            className="min-h-11 gap-1.5 md:min-h-10"
          >
            <Plus size={16} aria-hidden="true" />
            {t("Admin.Money.addInstallment")}
          </Button>
        </div>
      </div>

      {missingRateCount > 0 && (
        <Notice tone="warning">
          {t("Admin.Money.missingRatesNotice").replace("{count}", String(missingRateCount))}
        </Notice>
      )}
      {activeTerminals.length === 0 && (
        <Notice tone="info">{t("Admin.Money.needActiveTerminalForPlan")}</Notice>
      )}
      {banner && <Notice tone={banner.tone}>{banner.text}</Notice>}

      <InstallmentDefaultCard value={installmentDefault} onSaved={setInstallmentDefault} />

      {groups.length === 0 ? (
        <p className="rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">
          {t("Admin.Money.channelsEmpty")}
        </p>
      ) : (
        <div className="space-y-4">
          {groups.map((group) => (
            <TerminalCard
              key={group.terminal.id}
              group={group}
              busyId={busyId}
              onToggleActive={handleToggleActive}
              onEditChannel={(ch) =>
                ch.kind === "pos"
                  ? setPosSheet({ open: true, editing: ch })
                  : setPlanSheet({ open: true, editing: ch, terminalId: ch.pos_channel_id })
              }
              onEditRate={setRateTarget}
              onOpenHistory={setHistoryTarget}
              onAddInstallmentForTerminal={(terminalId) => setPlanSheet({ open: true, editing: null, terminalId })}
            />
          ))}
        </div>
      )}

      <PosTerminalSheet
        open={posSheet.open}
        editing={posSheet.editing}
        activePlansCount={editingPosActivePlans}
        onClose={() => setPosSheet({ open: false, editing: null })}
        onSaved={handleSaved}
      />

      <InstallmentPlanSheet
        open={planSheet.open}
        editing={planSheet.editing}
        terminals={terminals}
        defaultTerminalId={planSheet.terminalId}
        onClose={() => setPlanSheet({ open: false, editing: null, terminalId: null })}
        onSaved={handleSaved}
      />

      <RateEditorSheet channel={rateTarget} onClose={() => setRateTarget(null)} onSaved={handleSaved} />

      <RateHistorySheet
        channel={historyTarget}
        onClose={() => setHistoryTarget(null)}
        onSetRate={(ch) => setRateTarget(ch)}
      />

      <ConfirmDialog
        open={deactivateConfirm !== null}
        title={t("Admin.Money.deactivateTerminalTitle")}
        message={
          deactivateConfirm
            ? t("Admin.Money.deactivateTerminalBody").replace("{count}", String(deactivateConfirm.childCount))
            : ""
        }
        confirmLabel={t("Admin.Money.deactivateConfirm")}
        destructive
        onCancel={() => setDeactivateConfirm(null)}
        onConfirm={() => {
          const target = deactivateConfirm?.channel;
          setDeactivateConfirm(null);
          if (target) void applyToggle(target, false);
        }}
      />

      <p className="text-xs text-muted-foreground">{t("Admin.Money.ownerOnlyChannelsNote")}</p>
    </section>
  );
}
