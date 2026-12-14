import { useI18n } from "@/lib/i18n/context";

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
        <h2 className="text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.OrderDetail.sectionAdminNotes")} <span className="block text-sm font-normal tracking-normal text-muted-foreground">{t("Admin.OrderDetail.adminNotesSubtitle")}</span></h2>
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
          className="d-press inline-flex min-h-11 items-center justify-center rounded-[10px] border border-input bg-background px-4 text-sm font-medium text-ink hover:bg-muted disabled:opacity-50 md:min-h-10"
        >
          {notesSaving ? t("Admin.Common.saving") : notesSaved ? t("Admin.OrderDetail.saved") : t("Admin.OrderDetail.saveNotes")}
        </button>
      </div>
  );
}
