import { useState } from "react";
import { Check, Pencil } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";

interface Props {
  label: string;
  editAria: string;
  busy: boolean;
  onSave: (next: string, done: () => void) => void;
  /** The spec's limit: 50 for an option name, 100 for a value. */
  maxLength: number;
}

/** A label with a pencil; Enter or the check saves, Escape cancels. A refused save keeps the field open. */
export function InlineRename({ label, editAria, busy, onSave, maxLength }: Props) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<string | null>(null);

  const save = () => {
    const next = (draft ?? "").trim();
    if (!next) return;
    if (next === label) { setDraft(null); return; }
    onSave(next, () => setDraft(null));
  };

  if (draft === null) {
    return (
      <span className="inline-flex items-center gap-1">
        {label}
        <button type="button" disabled={busy} onClick={() => setDraft(label)} aria-label={editAria}
          className="text-muted-foreground hover:text-foreground disabled:opacity-50">
          <Pencil size={11} aria-hidden />
        </button>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1">
      <input
        autoFocus
        value={draft}
        maxLength={maxLength}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); save(); }
          if (e.key === "Escape") { e.stopPropagation(); setDraft(null); }
        }}
        aria-label={editAria}
        className="w-28 rounded border border-border bg-background px-2 py-0.5 text-xs font-normal"
      />
      <button type="button" disabled={busy || !draft.trim()} onClick={save} aria-label={t("Admin.Common.save")}
        className="text-muted-foreground hover:text-foreground disabled:opacity-50">
        <Check size={13} aria-hidden />
      </button>
    </span>
  );
}
