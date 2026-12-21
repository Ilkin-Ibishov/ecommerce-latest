import { TriangleAlert } from "lucide-react";
import type { Permission } from "@workspace/common";
import { useI18n } from "@/lib/i18n/context";
import { fill } from "@/lib/i18n/fill";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Switch } from "@/components/ui/switch";
import {
  EDITOR_MODULES, SENSITIVE_KEYS, moduleLevel, moduleLevels, requiresOf, setModuleLevel, toggleKey,
  type EditorModule, type KeyChange, type ModuleLevel,
} from "@/lib/team/permission-catalog";
import { LEVEL_KEYS, MODULE_KEYS, PERMISSION_LABEL_KEYS, SENSITIVE_TEXT_KEYS } from "@/lib/team/team-labels";
import { cn } from "@/lib/utils";

/** The section and level a sensitive key needs, for its "Needs: …" line (null: reviews.moderate needs none). */
export function requirementOf(key: Permission): { module: EditorModule; level: ModuleLevel } | null {
  const requires = requiresOf(key);
  if (!requires) return null;
  const [module, kind] = requires.split(".");
  return { module: module as EditorModule, level: kind === "manage" ? 2 : 1 };
}

/**
 * #542 (rbac-v1.md §4, §8.1, S45; mockup "Bölmələr" and "Həssas əməllər"): one choice per section and a switch per
 * sensitive action. Every change goes through the closed-set rules of permission-catalog.ts, so the set the owner
 * saves is always one the server accepts.
 */
export function PermissionEditor({
  keys, readOnly, isOwner, onChange,
}: {
  keys: readonly Permission[];
  readOnly: boolean;
  isOwner: boolean;
  onChange: (change: KeyChange) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <section aria-labelledby="perm-modules" className="rounded-2xl border border-border">
        <div className="border-b border-border px-4 pb-3 pt-4">
          <h2 id="perm-modules" className="text-base font-semibold">{t("Admin.Team.modulesTitle")}</h2>
          <p className="mt-1 text-[13px] text-muted-foreground">{t("Admin.Team.modulesText")}</p>
        </div>
        {EDITOR_MODULES.map((m) => {
          const level = moduleLevel(keys, m);
          const label = t(MODULE_KEYS[m].label);
          return (
            <div key={m} className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5 last:border-b-0">
              <div className="min-w-0 flex-[1_1_260px]">
                <div className="text-sm font-semibold">{label}</div>
                <div className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t(MODULE_KEYS[m].help)}</div>
              </div>
              <SegmentedControl
                aria-label={label}
                value={String(level) as "0" | "1" | "2"}
                disabled={readOnly}
                options={moduleLevels(m).map((l) => ({ value: String(l) as "0" | "1" | "2", label: t(LEVEL_KEYS[l]) }))}
                onValueChange={(v) => onChange(setModuleLevel(keys, m, Number(v) as ModuleLevel))}
                className="w-full sm:w-auto"
              />
              {m === "employees" && level === 2 && isOwner && (
                <p className="basis-full rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning-text">{t("Admin.Team.employeesWarn")}</p>
              )}
            </div>
          );
        })}
      </section>

      <section aria-labelledby="perm-sensitive" className="rounded-2xl border border-warning/40">
        <div className="flex items-start gap-2.5 rounded-t-2xl border-b border-warning/30 bg-warning/5 px-4 pb-3 pt-4">
          <TriangleAlert className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden="true" />
          <div>
            <h2 id="perm-sensitive" className="text-base font-semibold">{t("Admin.Team.sensitiveTitle")}</h2>
            <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{t("Admin.Team.sensitiveText")}</p>
          </div>
        </div>
        {SENSITIVE_KEYS.map((key) => {
          const on = keys.includes(key);
          const need = requirementOf(key);
          const textKey = SENSITIVE_TEXT_KEYS[key];
          return (
            <div key={key} className={cn("flex items-start gap-3.5 border-t border-border px-4 py-3.5 first-of-type:border-t-0", on && "bg-warning/5")}>
              <Switch
                checked={on}
                disabled={readOnly}
                aria-label={t(PERMISSION_LABEL_KEYS[key])}
                onCheckedChange={() => onChange(toggleKey(keys, key))}
                className="mt-0.5"
              />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold">{t(PERMISSION_LABEL_KEYS[key])}</div>
                {textKey && <div className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t(textKey)}</div>}
                <div className="mt-1 text-xs text-muted-foreground">
                  {need
                    ? fill(t("Admin.Team.requiresLevel"), { module: t(MODULE_KEYS[need.module].label), level: t(LEVEL_KEYS[need.level]) })
                    : t("Admin.Team.sens.no_requires")}
                </div>
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
}
