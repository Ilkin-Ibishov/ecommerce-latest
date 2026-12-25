import { useId, useState } from "react";
import { ClipboardCheck, Sparkles } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SegmentedControl } from "@/components/ui/segmented-control";

interface NewStocktakeModalProps {
  open: boolean;
  /** #541: an opening count needs stock.adjust. */
  canOpeningCount: boolean;
  onClose: () => void;
  onCreated: (stocktakeId: string) => void;
}

export function NewStocktakeModal({ open, canOpeningCount, onClose, onCreated }: NewStocktakeModalProps) {
  const { t } = useI18n();
  const titleId = useId();
  const notesId = useId();
  const [title, setTitle] = useState("");
  const [isOpeningCount, setIsOpeningCount] = useState(false);
  // S4 (rules §3): a count is full or partial; partial is the default because it never sets anything to 0.
  const [scope, setScope] = useState<"partial" | "full">("partial");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError(t("Admin.Stocktakes.titleRequired"));
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const payload: Record<string, any> = {
        title: title.trim(),
        notes: notes.trim() || undefined,
        is_opening_count: canOpeningCount ? isOpeningCount : false,
        is_full: scope === "full",
      };

      const res = await adminJson<{ id: string }>(apiUrl("/admin/stocktakes"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      onCreated(res.id);
    } catch (err: any) {
      setError(err?.message || t("Admin.Stocktakes.createFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen && !saving) onClose(); }}>
      <DialogContent className="max-w-lg p-0" aria-describedby={undefined}>
        <DialogHeader className="px-6 py-4 border-b border-border bg-muted/30">
          <DialogTitle className="flex items-center gap-2 text-base font-semibold">
            <ClipboardCheck size={20} className="text-brand" aria-hidden="true" />
            <span>{t("Admin.Stocktakes.newCount")}</span>
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {error && <div role="alert" className="p-3 text-sm text-destructive bg-destructive/10 rounded-lg">{error}</div>}

          <div>
            <label htmlFor={titleId} className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
              {t("Admin.Stocktakes.titleLabel")}
            </label>
            <input
              id={titleId}
              type="text"
              required
              autoFocus
              placeholder={t("Admin.Stocktakes.titlePlaceholder")}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-input bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {t("Admin.StocktakeScope.label")}
            </span>
            <SegmentedControl
              aria-label={t("Admin.StocktakeScope.label")}
              options={[
                { value: "partial", label: t("Admin.StocktakeScope.partial") },
                { value: "full", label: t("Admin.StocktakeScope.full") },
              ]}
              value={scope}
              onValueChange={setScope}
            />
            <p className="text-xs text-muted-foreground leading-relaxed">
              {scope === "full" ? t("Admin.StocktakeScope.fullHint") : t("Admin.StocktakeScope.partialHint")}
            </p>
          </div>

          {canOpeningCount && (
            <div className="p-4 rounded-xl border border-primary/20 bg-primary/5 space-y-2">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isOpeningCount}
                  onChange={(e) => setIsOpeningCount(e.target.checked)}
                  className="w-4 h-4 rounded border-input text-brand focus:ring-primary"
                />
                <span className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                  <Sparkles size={16} className="text-amber-500" aria-hidden="true" />
                  {t("Admin.Stocktakes.openingLabel")}
                </span>
              </label>
              <p className="text-xs text-muted-foreground leading-relaxed pl-7">
                {t("Admin.Stocktakes.openingHint")}
              </p>
            </div>
          )}

          <div>
            <label htmlFor={notesId} className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
              {t("Admin.Stocktakes.notesLabel")}
            </label>
            <textarea
              id={notesId}
              rows={2}
              placeholder={t("Admin.Stocktakes.notesPlaceholder")}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3.5 py-2 rounded-lg border border-input bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary resize-none"
            />
          </div>

          <div className="sticky bottom-0 z-10 -mx-6 -mb-6 flex items-center justify-end gap-3 border-t border-border bg-background px-6 py-4">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium rounded-lg text-muted-foreground hover:bg-muted"
            >
              {t("Admin.Common.cancel")}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-sm font-semibold rounded-lg bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              {saving ? t("Admin.Stocktakes.creating") : t("Admin.Stocktakes.startCounting")}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
