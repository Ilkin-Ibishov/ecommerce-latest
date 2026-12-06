import { useCallback, useEffect } from "react";
import { useLocation } from "wouter";
import { useConfirm, type ConfirmDialogControlledProps } from "@/lib/hooks/useConfirm";
import { useI18n } from "@/lib/i18n/context";

export interface UseUnsavedChangesResult {
  /** Runs `onProceed` immediately if clean; otherwise asks for confirmation. */
  confirmDiscard: (onProceed: () => void) => void;
  /** Spread into `<ConfirmDialog {...dialogProps} />`. */
  dialogProps: ConfirmDialogControlledProps & { confirmLabel: string; cancelLabel: string };
}

/**
 * Guards unsaved form edits against tab close (`beforeunload`) and in-app
 * admin link clicks while `dirty` is true.
 */
export function useUnsavedChanges(dirty: boolean): UseUnsavedChangesResult {
  const { t } = useI18n();
  const [location, setLocation] = useLocation();
  const { confirm, dialogProps } = useConfirm();

  const confirmDiscard = useCallback(
    (onProceed: () => void) => {
      if (!dirty) {
        onProceed();
        return;
      }
      confirm({
        title: t("Admin.Common.unsavedChangesTitle"),
        message: t("Admin.Common.unsavedChangesMessage"),
        destructive: true,
        onConfirm: onProceed,
      });
    },
    [dirty, confirm, t],
  );

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    if (!dirty) return;
    const onDocClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const href = anchor.getAttribute("href");
      if (!href || !href.startsWith("/admin") || href === location) return;
      e.preventDefault();
      e.stopPropagation();
      confirmDiscard(() => setLocation(href));
    };
    document.addEventListener("click", onDocClick, true);
    return () => document.removeEventListener("click", onDocClick, true);
  }, [dirty, location, setLocation, confirmDiscard]);

  return {
    confirmDiscard,
    dialogProps: {
      ...dialogProps,
      confirmLabel: t("Admin.Common.discard"),
      cancelLabel: t("Admin.Common.cancel"),
    },
  };
}
