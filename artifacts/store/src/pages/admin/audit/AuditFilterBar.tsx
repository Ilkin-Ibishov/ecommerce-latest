import { useId, useMemo, useState } from "react";
import { X } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import type { MessageKey } from "@/lib/i18n/messages";
import { ACTION_LABEL_KEYS } from "@/components/admin/audit-action-labels";
import { AREA_LABEL_KEYS, AUDIT_AREAS, actionsInArea, auditArea } from "@/components/admin/audit-areas";
import { EMPTY_FILTERS, PRESETS, presetRange, type AuditFilters, type Preset } from "@/pages/admin/audit/audit-filters";

/** #654: person, area, action (grouped, searchable), period buttons and dates, with the active filters as chips. */
export interface AuditPerson { id: string; name: string }

const PRESET_KEYS: Record<Preset, MessageKey> = {
  today: "Admin.Audit.presets.today",
  yesterday: "Admin.Audit.presets.yesterday",
  days7: "Admin.Audit.presets.days7",
  days30: "Admin.Audit.presets.days30",
  month: "Admin.Audit.presets.month",
};

const FIELD = "h-11 min-w-0 rounded-[10px] border border-input bg-background px-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-ring md:h-10";

export function AuditFilterBar({ filters, people, onChange }: {
  filters: AuditFilters;
  people: readonly AuditPerson[];
  onChange: (next: AuditFilters) => void;
}) {
  const { t } = useI18n();
  const fromId = useId();
  const toId = useId();
  const [search, setSearch] = useState("");
  const set = (patch: Partial<AuditFilters>) => onChange({ ...filters, ...patch });
  const actionLabel = (a: string) => (ACTION_LABEL_KEYS[a] ? t(ACTION_LABEL_KEYS[a]!) : a);

  // Grouped by area, sorted by the Azerbaijani alphabet inside each group, narrowed by the search box.
  const groups = useMemo(() => {
    const q = search.trim().toLocaleLowerCase("az");
    const label = (a: string) => (ACTION_LABEL_KEYS[a] ? t(ACTION_LABEL_KEYS[a]!) : a);
    return AUDIT_AREAS.filter((area) => !filters.area || area === filters.area).map((area) => ({
      area,
      actions: actionsInArea(area)
        .map((a) => ({ a, label: label(a) }))
        .filter((o) => !q || o.label.toLocaleLowerCase("az").includes(q) || o.a === filters.action)
        .sort((x, y) => x.label.localeCompare(y.label, "az")),
    })).filter((g) => g.actions.length > 0);
  }, [search, filters.area, filters.action, t]);

  const activePreset = PRESETS.find((p) => {
    const r = presetRange(p);
    return r.from === filters.from && r.to === filters.to;
  });
  const person = people.find((p) => p.id === filters.actor);
  const chips: Array<{ key: keyof AuditFilters | "period"; text: string }> = [];
  if (filters.actor) chips.push({ key: "actor", text: person?.name ?? t("Admin.Audit.unknownAdmin") });
  if (filters.area) chips.push({ key: "area", text: t(AREA_LABEL_KEYS[filters.area as keyof typeof AREA_LABEL_KEYS]) });
  if (filters.action) chips.push({ key: "action", text: actionLabel(filters.action) });
  if (filters.from || filters.to) {
    chips.push({ key: "period", text: activePreset ? t(PRESET_KEYS[activePreset]) : `${filters.from || "…"} – ${filters.to || "…"}` });
  }
  const clear = (key: (typeof chips)[number]["key"]) => set(key === "period" ? { from: "", to: "" } : { [key]: "" });

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <select aria-label={t("Admin.Audit.filterPerson")} value={filters.actor} onChange={(e) => set({ actor: e.target.value })} className={FIELD}>
          <option value="">{t("Admin.Audit.filterAllPeople")}</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select
          aria-label={t("Admin.Audit.filterArea")}
          value={filters.area}
          onChange={(e) => set({ area: e.target.value, action: filters.action && auditArea(filters.action) !== e.target.value ? "" : filters.action })}
          className={FIELD}
        >
          <option value="">{t("Admin.Audit.filterAllAreas")}</option>
          {AUDIT_AREAS.map((a) => <option key={a} value={a}>{t(AREA_LABEL_KEYS[a])}</option>)}
        </select>
        <div className="flex min-w-0 flex-col gap-2">
          <input
            type="search"
            aria-label={t("Admin.Audit.filterSearchAction")}
            placeholder={t("Admin.Audit.filterSearchAction")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={FIELD}
          />
          <select aria-label={t("Admin.Audit.columnAction")} value={filters.action} onChange={(e) => set({ action: e.target.value })} className={FIELD}>
            <option value="">{t("Admin.Audit.filterAllActions")}</option>
            {groups.map((g) => (
              <optgroup key={g.area} label={t(AREA_LABEL_KEYS[g.area])}>
                {g.actions.map((o) => <option key={o.a} value={o.a}>{o.label}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {PRESETS.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={activePreset === p}
            onClick={() => set(presetRange(p))}
            className="h-9 rounded-full border border-input px-3 text-xs font-medium text-ink hover:bg-muted aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background"
          >
            {t(PRESET_KEYS[p])}
          </button>
        ))}
        <label htmlFor={fromId} className="text-xs text-muted-foreground">{t("Admin.Audit.filterFrom")}</label>
        <input id={fromId} type="date" value={filters.from} onChange={(e) => set({ from: e.target.value })} className={FIELD} />
        <label htmlFor={toId} className="text-xs text-muted-foreground">{t("Admin.Audit.filterTo")}</label>
        <input id={toId} type="date" value={filters.to} onChange={(e) => set({ to: e.target.value })} className={FIELD} />
      </div>

      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" aria-label={t("Admin.Audit.activeFilters")}>
          {chips.map((c) => (
            <button key={c.key} type="button" onClick={() => clear(c.key)} className="inline-flex h-8 items-center gap-1 rounded-full bg-muted px-3 text-xs text-ink">
              {c.text}
              <X size={12} aria-hidden="true" />
              <span className="sr-only">{t("Admin.Audit.removeFilter")}</span>
            </button>
          ))}
          <button type="button" onClick={() => onChange(EMPTY_FILTERS)} className="d-link text-xs">{t("Admin.Audit.clearFilters")}</button>
        </div>
      )}
    </div>
  );
}
