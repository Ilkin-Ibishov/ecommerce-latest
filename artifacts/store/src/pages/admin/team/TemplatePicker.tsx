import { useEffect, useState } from "react";
import { Link } from "wouter";
import type { RoleTemplate } from "@workspace/api-client-react";
import { useI18n } from "@/lib/i18n/context";
import { fill } from "@/lib/i18n/fill";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { normalizeKeys } from "@/lib/team/permission-catalog";
import { listRoleTemplates } from "@/lib/team/team-api";
import { TEMPLATE_KEYS, permissionLabel, refusalMessage, templateLabel } from "@/lib/team/team-labels";
import { roleBrief, seesLabels } from "@/pages/admin/team/role-brief";

/**
 * #542 (§5.1, S12, S16; mockup "Yeni rol: şablon seçin"): the seven read-only templates. Picking one opens the
 * editor with a copy; the template itself never changes.
 */
export function TemplatePicker() {
  const { t } = useI18n();
  const [templates, setTemplates] = useState<RoleTemplate[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void listRoleTemplates().then((r) => {
      if (!live) return;
      if (r.ok) setTemplates(r.data);
      else setError(refusalMessage(t, r.refusal));
    });
    return () => { live = false; };
  }, [t]);

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title={t("Admin.Team.pickTitle")}
        subtitle={t("Admin.Team.pickText")}
        back={{ href: "/admin/team/roles", label: t("Admin.Team.backToRoles") }}
      />
      {error && <Notice tone="danger">{error}</Notice>}
      {!templates && !error && <Skeleton className="h-40 rounded-2xl" />}
      <ul className="grid gap-3 sm:grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
        {(templates ?? []).map((tpl) => {
          const brief = roleBrief(normalizeKeys(tpl.permissions));
          return (
            <li key={tpl.key}>
              <Link
                href={`/admin/team/roles/new?template=${encodeURIComponent(tpl.key)}`}
                className="flex h-full flex-col gap-2 rounded-2xl border border-border p-4 text-left hover:border-foreground/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="text-base font-semibold">{templateLabel(t, tpl.key)}</span>
                {TEMPLATE_KEYS[tpl.key] && <span className="text-[13px] leading-snug">{t(TEMPLATE_KEYS[tpl.key].text)}</span>}
                <span className="text-xs leading-relaxed text-muted-foreground">
                  {fill(t("Admin.Team.templateSees"), { list: seesLabels(t, brief).join(", ") || t("Admin.Team.nothing") })}
                </span>
                <span className="text-xs text-warning-text">
                  {brief.sensitive.length
                    ? fill(t("Admin.Team.templateSensitive"), { list: brief.sensitive.map((k) => permissionLabel(t, k)).join(", ") })
                    : t("Admin.Team.templateNoSensitive")}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
