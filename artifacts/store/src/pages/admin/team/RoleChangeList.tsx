import { useI18n } from "@/lib/i18n/context";
import { fill } from "@/lib/i18n/fill";
import { isLoss, type RoleChangeLine } from "@/lib/team/role-changes";
import { LEVEL_KEYS, MODULE_KEYS, permissionLabel } from "@/lib/team/team-labels";
import { cn } from "@/lib/utils";

/** The words of one S20 line: "Kassa: Baxır → İdarə edir", "Açılır: Sifarişi ləğv etmək". */
export function changeLineText(t: (key: string) => string, line: RoleChangeLine): string {
  if (line.kind === "level") {
    return fill(t("Admin.Team.changeLevel"), {
      module: t(MODULE_KEYS[line.module].label), from: t(LEVEL_KEYS[line.from]), to: t(LEVEL_KEYS[line.to]),
    });
  }
  return fill(t(line.kind === "on" ? "Admin.Team.changeOn" : "Admin.Team.changeOff"), { name: permissionLabel(t, line.key) });
}

/** #542 (S20): the changes listed in the confirmation shown before a role with members is saved. */
export function RoleChangeList({ lines }: { lines: readonly RoleChangeLine[] }) {
  const { t } = useI18n();
  return (
    <ul className="list-disc space-y-0.5 rounded-xl border border-border py-2.5 pl-8 pr-3.5 text-[13px] leading-relaxed" data-testid="role-change-list">
      {lines.map((line) => (
        <li key={line.kind === "level" ? line.module : line.key} className={cn(isLoss(line) && "text-destructive")}>
          {changeLineText(t, line)}
        </li>
      ))}
    </ul>
  );
}
