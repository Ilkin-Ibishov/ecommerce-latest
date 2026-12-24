import { useEffect, useId, useRef, useState } from "react";
import { Search } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import type { MessageKey } from "@/lib/i18n/messages";
import { AREA_LABEL_KEYS, AUDIT_AREAS } from "@/components/admin/audit-areas";
import { EMPTY_FILTERS, PRESETS, presetRange, type AuditFilters, type Preset } from "@/pages/admin/audit/audit-filters";
import { QUICK_FILTERS, type QuickFilter } from "@/pages/admin/audit/audit-feed";

/**
 * "Kim nə etdi" filters (redesign): a search box, three plain choices (who, topic, when) and four quick filters
 * that answer the questions owners ask most. Everything stays in the URL, so a link opens the same view.
 */
export interface AuditPerson { id: string; name: string }

const PRESET_KEYS: Record<Preset, MessageKey> = {
  today: "Admin.Audit.presets.today",
  yesterday: "Admin.Audit.presets.yesterday",
  days7: "Admin.Audit.presets.days7",
  days30: "Admin.Audit.presets.days30",
  month: "Admin.Audit.presets.month",
};
const QUICK_KEYS: Record<QuickFilter, MessageKey> = {
  deleted: "Admin.AuditFeed.quickDeleted",
  moneyOut: "Admin.AuditFeed.quickMoneyOut",
  discounts: "Admin.AuditFeed.quickDiscounts",
  refused: "Admin.AuditFeed.quickRefused",
};

const FIELD = "h-11 w-full min-w-0 rounded-[10px] border border-input bg-background px-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-ring md:h-10";
const PILL = "h-9 shrink-0 rounded-full border border-input bg-background px-3 text-[13px] text-ink hover:bg-muted aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background";

export function AuditFilterBar({ filters, people, onChange }: {
  filters: AuditFilters;
  people: readonly AuditPerson[];
  onChange: (next: AuditFilters) => void;
}) {
  const { t } = useI18n();
  const ids = { q: useId(), who: useId(), area: useId(), when: useId(), from: useId(), to: useId() };
  const set = (patch: Partial<AuditFilters>) => onChange({ ...filters, ...patch });

  // The search box applies 350 ms after typing stops; the latest filters and handler are read from refs.
  const [q, setQ] = useState(filters.q);
  const latest = useRef({ filters, onChange });
  latest.current = { filters, onChange };
  useEffect(() => setQ(filters.q), [filters.q]);
  useEffect(() => {
    const next = q.trim();
    if (next === latest.current.filters.q) return;
    const id = setTimeout(() => latest.current.onChange({ ...latest.current.filters, q: next }), 350);
    return () => clearTimeout(id);
  }, [q]);

  const activePreset = PRESETS.find((p) => {
    const r = presetRange(p);
    return r.from === filters.from && r.to === filters.to;
  });
  const [custom, setCustom] = useState(false);
  const when = activePreset ?? (filters.from || filters.to || custom ? "custom" : "");
  const onWhen = (v: string) => {
    if (v === "custom") { setCustom(true); return; }
    setCustom(false);
    set(v ? presetRange(v as Preset) : { from: "", to: "" });
  };
  const any = Object.values(filters).some((v) => v !== "");

  return (
    <div className="space-y-3">
      <label htmlFor={ids.q} className="sr-only">{t("Admin.AuditFeed.searchLabel")}</label>
      <div className="relative">
        <Search size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input id={ids.q} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Admin.AuditFeed.searchPlaceholder")} className={`${FIELD} pl-9`} />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label htmlFor={ids.who} className="flex flex-col gap-1 text-xs text-muted-foreground">
          {t("Admin.AuditFeed.who")}
          <select id={ids.who} value={filters.actor} onChange={(e) => set({ actor: e.target.value })} className={FIELD}>
            <option value="">{t("Admin.AuditFeed.everyone")}</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label htmlFor={ids.area} className="flex flex-col gap-1 text-xs text-muted-foreground">
          {t("Admin.AuditFeed.area")}
          <select id={ids.area} value={filters.area} onChange={(e) => set({ area: e.target.value, action: "" })} className={FIELD}>
            <option value="">{t("Admin.AuditFeed.allAreas")}</option>
            {AUDIT_AREAS.filter((a) => a !== "other").map((a) => <option key={a} value={a}>{t(AREA_LABEL_KEYS[a])}</option>)}
          </select>
        </label>
        <label htmlFor={ids.when} className="flex flex-col gap-1 text-xs text-muted-foreground">
          {t("Admin.AuditFeed.when")}
          <select id={ids.when} value={when} onChange={(e) => onWhen(e.target.value)} className={FIELD}>
            <option value="">{t("Admin.AuditFeed.anyTime")}</option>
            {PRESETS.map((p) => <option key={p} value={p}>{t(PRESET_KEYS[p])}</option>)}
            <option value="custom">{t("Admin.AuditFeed.customDates")}</option>
          </select>
        </label>
      </div>
      {when === "custom" && (
        <div className="grid grid-cols-2 gap-3 sm:max-w-md">
          <label htmlFor={ids.from} className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t("Admin.Audit.filterFrom")}
            <input id={ids.from} type="date" value={filters.from} onChange={(e) => set({ from: e.target.value })} className={FIELD} />
          </label>
          <label htmlFor={ids.to} className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t("Admin.Audit.filterTo")}
            <input id={ids.to} type="date" value={filters.to} onChange={(e) => set({ to: e.target.value })} className={FIELD} />
          </label>
        </div>
      )}
      <div className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label={t("Admin.AuditFeed.quickLabel")}>
        {QUICK_FILTERS.map((k) => (
          <button key={k} type="button" aria-pressed={filters.quick === k} onClick={() => set({ quick: filters.quick === k ? "" : k, action: "" })} className={PILL}>
            {t(QUICK_KEYS[k])}
          </button>
        ))}
        {any && (
          <button type="button" onClick={() => { setQ(""); setCustom(false); onChange(EMPTY_FILTERS); }} className="d-link ml-1 shrink-0 text-[13px]">
            {t("Admin.AuditFeed.clearFilters")}
          </button>
        )}
      </div>
    </div>
  );
}
