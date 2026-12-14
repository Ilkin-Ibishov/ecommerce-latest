import { useEffect, useId, useRef, useState } from "react";
import { Check, X, Pencil } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";

const FIELD =
  "min-h-12 w-full flex-1 rounded-[10px] border border-input bg-background px-3.5 py-2.5 text-base text-ink placeholder:text-subtle " +
  "transition-colors duration-[120ms] focus:border-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/30";

const ICON_BTN =
  "d-press flex size-12 shrink-0 items-center justify-center rounded-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

/** A labelled value with an "Edit" button; editing shows the field with save and cancel. */
export function InlineEditor({
  label, value, onSave, readOnly = false, placeholder = "", multiline = false,
}: {
  label: string;
  value: string;
  onSave?: (v: string) => Promise<boolean>;
  readOnly?: boolean;
  placeholder?: string;
  multiline?: boolean;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const fieldId = useId();

  useEffect(() => { setDraft(value); }, [value]);
  useEffect(() => {
    if (!editing) return;
    (multiline ? areaRef.current : inputRef.current)?.focus();
  }, [editing, multiline]);

  const handleSave = async () => {
    if (!onSave) return;
    setSaving(true);
    const ok = await onSave(draft.trim());
    setSaving(false);
    if (ok) setEditing(false);
  };

  const handleCancel = () => { setDraft(value); setEditing(false); };

  return (
    <div className="flex flex-col gap-1.5 border-b border-border py-4 first:pt-0 last:border-b-0 last:pb-0">
      <label htmlFor={editing ? fieldId : undefined} className="text-[13px] font-medium text-muted-foreground">{label}</label>
      {editing ? (
        <div className="d-fade flex items-start gap-2">
          {multiline ? (
            <textarea
              id={fieldId}
              ref={areaRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") handleCancel(); }}
              rows={3}
              placeholder={placeholder}
              className={cn(FIELD, "resize-none")}
            />
          ) : (
            <input
              id={fieldId}
              ref={inputRef}
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={placeholder}
              onKeyDown={(e) => {
                // While an IME is composing a word, Enter confirms the word: only a plain Enter saves.
                if (e.key === "Enter" && !e.nativeEvent.isComposing) handleSave();
                if (e.key === "Escape") handleCancel();
              }}
              className={FIELD}
            />
          )}
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            aria-label={t("StoreBuy.account.save")}
            className={cn(ICON_BTN, "bg-primary text-primary-foreground hover:bg-primary/90")}
          >
            {saving
              ? <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-primary-foreground/40 border-t-primary-foreground motion-reduce:animate-none" />
              : <Check size={18} aria-hidden="true" />}
          </button>
          <button
            type="button"
            onClick={handleCancel}
            disabled={saving}
            aria-label={t("StoreBuy.account.cancel")}
            className={cn(ICON_BTN, "border border-input bg-background text-ink hover:bg-muted")}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      ) : (
        <div className="flex min-h-11 items-center justify-between gap-3">
          <p className={cn("min-w-0 break-words text-base leading-relaxed", value ? "text-ink" : "text-subtle")}>
            {value || placeholder || "—"}
          </p>
          {!readOnly && onSave && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              aria-label={`${t("StoreBuy.account.edit")}: ${label}`}
              className="d-press inline-flex h-11 shrink-0 items-center gap-1.5 rounded-[10px] border border-input px-3.5 text-sm font-medium text-ink hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-10"
            >
              <Pencil size={14} aria-hidden="true" />
              <span aria-hidden="true">{t("StoreBuy.account.edit")}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
