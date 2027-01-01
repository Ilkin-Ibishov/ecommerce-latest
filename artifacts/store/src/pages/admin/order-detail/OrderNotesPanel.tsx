import { useI18n } from "@/lib/i18n/context";

import { dButtonVariants } from "@/components/ui/button";
export function OrderNotesPanel({
  adminNotes, setAdminNotes, notesSaving, notesSaved, handleSaveNotes,
}: {
  adminNotes: string;
  setAdminNotes: (value: string) => void;
  notesSaving: boolean;
  notesSaved: boolean;
  handleSaveNotes: () => void;
}) {
  const { t } = useI18n();
  return (
      <div className="rounded-2xl border border-border bg-card p-4 md:p-6 space-y-3 no-print">
        <div>
          <h2 className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.OrderDetail.sectionAdminNotes")}</h2>
          <p className="text-sm text-muted-foreground">{t("Admin.OrderDetail.adminNotesSubtitle")}</p>
        </div>
        <textarea
          aria-label={t("Admin.OrderDetail.sectionAdminNotes")}
          value={adminNotes}
          onChange={(e) => setAdminNotes(e.target.value)}
          rows={3}
          placeholder={t("Admin.OrderDetail.notesPlaceholder")}
          className="w-full resize-none rounded-[10px] border border-input bg-background px-3 py-2.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-ring"
        />
        <button
          onClick={handleSaveNotes}
          disabled={notesSaving}
          className={dButtonVariants({ variant: "outline" })}
        >
          {notesSaving ? t("Admin.Common.saving") : notesSaved ? t("Admin.OrderDetail.saved") : t("Admin.OrderDetail.saveNotes")}
        </button>
      </div>
  );
}
