import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";

/** True on Apple keyboards, where the palette opens with ⌘K instead of Ctrl K. */
export function isApplePlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

/** The keyboard shortcut chip shown on search launchers (hidden on touch-only phones). */
export function ShortcutHint({ className }: { className?: string }) {
  const { t } = useI18n();
  return (
    <kbd
      aria-hidden="true"
      className={cn(
        "hidden rounded-[5px] border border-input px-1.5 py-px font-sans text-xs text-muted-foreground md:inline-block",
        className,
      )}
    >
      {isApplePlatform() ? t("Admin.Shell.shortcutMac") : t("Admin.Shell.shortcutCtrl")}
    </kbd>
  );
}
