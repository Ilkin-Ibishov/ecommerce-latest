import type { Permission } from "@workspace/common";
import { useI18n } from "@/lib/i18n/context";
import { permissionLabel } from "@/lib/team/team-labels";
import { roleBrief, seesLabels } from "@/pages/admin/team/role-brief";

/**
 * #542 (mockup: add employee, change role): three lines on what the chosen role will see, not see, and which
 * sensitive actions it holds. A courier has its own screen and no store role.
 */
export function RoleBriefLines({ keys }: { keys: readonly Permission[] | "courier" }) {
  const { t } = useI18n();
  let sees: string;
  let notSees: string;
  let sensitive: string;
  if (keys === "courier") {
    sees = t("Admin.Team.courierSees");
    notSees = t("Admin.Team.courierNotSees");
    sensitive = t("Admin.Team.none");
  } else {
    const brief = roleBrief(keys);
    sees = seesLabels(t, brief).join(", ") || t("Admin.Team.nothing");
    notSees = (brief.notSees.map((k) => t(k)).join(", ") || t("Admin.Team.seesAll"))
      + (brief.seesCost ? "" : `. ${t("Admin.Team.noCost")}`);
    sensitive = brief.sensitive.map((k) => permissionLabel(t, k)).join(", ") || t("Admin.Team.none");
  }
  return (
    <dl className="space-y-1.5 rounded-xl border border-border p-3 text-[13px] leading-relaxed" data-testid="role-brief">
      <div><dt className="inline text-muted-foreground">{t("Admin.Team.briefSees")}</dt> <dd className="inline">{sees}</dd></div>
      <div><dt className="inline text-muted-foreground">{t("Admin.Team.briefNotSees")}</dt> <dd className="inline">{notSees}</dd></div>
      <div><dt className="inline text-muted-foreground">{t("Admin.Team.briefSensitive")}</dt> <dd className="inline">{sensitive}</dd></div>
    </dl>
  );
}
