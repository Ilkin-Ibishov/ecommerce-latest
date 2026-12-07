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
      <div className="bg-card border border-border rounded-xl p-5 space-y-3 no-print">
        <h2 className="font-semibold text-sm">{t("Admin.OrderDetail.sectionAdminNotes")} <span className="text-xs font-normal text-muted-foreground">{t("Admin.OrderDetail.adminNotesSubtitle")}</span></h2>
        <textarea
          aria-label={t("Admin.OrderDetail.sectionAdminNotes")}
          value={adminNotes}
          onChange={(e) => setAdminNotes(e.target.value)}
          rows={3}
          placeholder={t("Admin.OrderDetail.notesPlaceholder")}
          className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-none"
        />
        <button
          onClick={handleSaveNotes}
          disabled={notesSaving}
          className="px-4 py-2 bg-secondary text-secondary-foreground rounded-lg text-sm font-medium hover:bg-secondary/80 transition disabled:opacity-50"
        >
          {notesSaving ? t("Admin.Common.saving") : notesSaved ? t("Admin.OrderDetail.saved") : t("Admin.OrderDetail.saveNotes")}
        </button>
      </div>
  );
}
