import { Archive, RotateCcw, Star } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";

interface Props {
  isDefault: boolean;
  isArchived: boolean;
  busy: boolean;
  onSetDefault: () => void;
  onArchive: () => void;
  onRestore: () => void;
}

/** Set-default, archive, and restore action buttons for an admin variant row (#754 Phase 4). */
export function VariantLifecycleButtons({
  isDefault,
  isArchived,
  busy,
  onSetDefault,
  onArchive,
  onRestore,
}: Props) {
  const { t } = useI18n();

  if (isArchived) {
    return (
      <button
        type="button"
        disabled={busy}
        onClick={onRestore}
        className="flex min-h-9 items-center gap-1 whitespace-nowrap px-2.5 py-1 rounded border border-border text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition disabled:opacity-50"
      >
        <RotateCcw size={12} aria-hidden /> {t("Admin.Variants.restore")}
      </button>
    );
  }

  return (
    <>
      {!isDefault && (
        <button
          type="button"
          disabled={busy}
          onClick={onSetDefault}
          className="flex min-h-9 items-center gap-1 whitespace-nowrap px-2.5 py-1 rounded border border-border text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition disabled:opacity-50"
        >
          <Star size={12} aria-hidden /> {t("Admin.Variants.setDefault")}
        </button>
      )}
      {!isDefault && (
        <button
          type="button"
          disabled={busy}
          onClick={onArchive}
          className="flex min-h-9 items-center gap-1 whitespace-nowrap px-2.5 py-1 rounded border border-border text-xs text-muted-foreground hover:text-destructive hover:border-destructive/50 hover:bg-destructive/5 transition disabled:opacity-50"
        >
          <Archive size={12} aria-hidden /> {t("Admin.Variants.archive")}
        </button>
      )}
    </>
  );
}
