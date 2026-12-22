import type { Permission } from "@workspace/common";
import { useI18n } from "@/lib/i18n/context";
import { permissionLabel } from "@/lib/team/team-labels";
import { roleBrief, seesLabels } from "@/pages/admin/team/role-brief";

/** #542 (mockup "Bu rolla işçi"): what an employee with the edited keys sees, live while the owner edits. */
export function RoleSummaryAside({ keys }: { keys: readonly Permission[] }) {
  const { t } = useI18n();
  const brief = roleBrief(keys);
  const sees = seesLabels(t, brief);
  const notSees = (brief.notSees.map((k) => t(k)).join(", ") || t("Admin.Team.seesAll"))
    + (brief.seesCost ? "" : `. ${t("Admin.Team.noCost")}.`);
  return (
    <aside className="rounded-2xl border border-border p-4 text-[13px] lg:sticky lg:top-4" aria-label={t("Admin.Team.asideTitle")}>
      <h2 className="text-sm font-semibold">{t("Admin.Team.asideTitle")}</h2>
      <div className="mt-3 text-muted-foreground">{t("Admin.Team.asideSees")}</div>
      {sees.length > 0 ? (
        <ul className="mt-1.5 flex flex-wrap gap-1.5" data-testid="role-sees">
          {sees.map((label, i) => <li key={brief.sees[i].labelKey} className="rounded-full bg-muted px-2.5 py-1">{label}</li>)}
        </ul>
      ) : (
        <p className="mt-1.5 leading-relaxed text-warning-text">{t("Admin.Team.asideNothing")}</p>
      )}
      <div className="mt-3 text-muted-foreground">{t("Admin.Team.asideNotSees")}</div>
      <p className="mt-1 leading-relaxed">{notSees}</p>
      <div className="mt-3 text-muted-foreground">{t("Admin.Team.asideSensitive")}</div>
      <p className="mt-1 leading-relaxed">{brief.sensitive.map((k) => permissionLabel(t, k)).join(", ") || t("Admin.Team.none")}</p>
      <p className="mt-3.5 text-xs leading-relaxed text-muted-foreground">{t("Admin.Team.asideOwnerOnly")}</p>
    </aside>
  );
}
