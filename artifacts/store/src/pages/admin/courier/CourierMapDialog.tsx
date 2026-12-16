import { useId, useRef, type PointerEvent, type RefObject } from "react";
import { ExternalLink, MapPin, X } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { dButtonVariants } from "@/components/ui/button";

interface MapTarget {
  id: string;
  label: string;
  href: string;
  external: boolean;
}

export function buildMapTargets(address: string, otherLabel: string): MapTarget[] {
  const q = encodeURIComponent(address);
  return [
    { id: "google", label: "Google Maps", href: `https://www.google.com/maps/search/?api=1&query=${q}`, external: true },
    { id: "waze", label: "Waze", href: `https://waze.com/ul?q=${q}&navigate=yes`, external: true },
    { id: "yandex", label: "Yandex Maps", href: `https://yandex.com/maps/?text=${q}`, external: true },
    { id: "apple", label: "Apple Maps", href: `https://maps.apple.com/?q=${q}`, external: true },
    { id: "geo", label: otherLabel, href: `geo:0,0?q=${q}`, external: false },
  ];
}

export function openMapDialog(dialog: HTMLDialogElement | null): void {
  if (!dialog) return;
  if (typeof dialog.showModal === "function") {
    if (!dialog.open) dialog.showModal();
    return;
  }
  dialog.setAttribute("open", "");
}

function closeMapDialog(dialog: HTMLDialogElement | null): void {
  if (!dialog) return;
  if (typeof dialog.close === "function" && dialog.open) {
    dialog.close();
    return;
  }
  dialog.removeAttribute("open");
}

function isOutsideDialog(e: PointerEvent<HTMLDialogElement>, dialog: HTMLDialogElement): boolean {
  const r = dialog.getBoundingClientRect();
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
}

/** Native modal `<dialog>` letting the courier open the customer's address in any installed map app. */
export function CourierMapDialog({ address, dialogRef }: { address: string; dialogRef: RefObject<HTMLDialogElement | null> }) {
  const { t } = useI18n();
  const titleId = useId();
  const descId = useId();
  const pressedOutsideRef = useRef(false);
  const targets = buildMapTargets(address, t("Admin.Delivery.otherMapApp"));

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as Record<string, string>)}
      aria-labelledby={titleId}
      aria-describedby={descId}
      onPointerDown={(e) => { pressedOutsideRef.current = isOutsideDialog(e, e.currentTarget); }}
      onPointerUp={(e) => {
        if (pressedOutsideRef.current && isOutsideDialog(e, e.currentTarget)) closeMapDialog(e.currentTarget);
        pressedOutsideRef.current = false;
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-border bg-card p-0 text-foreground shadow-xl overscroll-contain backdrop:bg-foreground/40 backdrop:backdrop-blur-[2px] backdrop:overflow-hidden backdrop:overscroll-contain"
    >
      <div className="space-y-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h1 id={titleId} className="text-base font-semibold text-ink">{t("Admin.Delivery.openInMaps")}</h1>
            <p id={descId} className="flex items-start gap-1.5 text-sm text-text-2">
              <MapPin size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>{address}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => closeMapDialog(dialogRef.current)}
            aria-label={t("Admin.Delivery.cancel")}
            className="flex size-10 shrink-0 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-muted hover:text-ink"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <p className="text-xs text-muted-foreground">{t("Admin.Delivery.chooseMapApp")}</p>

        <ul className="space-y-2">
          {targets.map((target) => (
            <li key={target.id}>
              <a
                href={target.href}
                target={target.external ? "_blank" : undefined}
                rel={target.external ? "noopener noreferrer" : undefined}
                onClick={() => closeMapDialog(dialogRef.current)}
                className="d-press flex min-h-11 items-center justify-between gap-2 rounded-[10px] border border-input bg-background px-4 text-sm font-semibold text-ink hover:bg-muted"
              >
                <span>{target.label}</span>
                <ExternalLink size={14} className="shrink-0 text-muted-foreground" aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>

        <form method="dialog" className="pt-1">
          <button
            type="submit"
            autoFocus
            onClick={() => closeMapDialog(dialogRef.current)}
            className={dButtonVariants({ variant: "outline", size: "touch", className: "w-full rounded-[10px]" })}
          >
            {t("Admin.Delivery.cancel")}
          </button>
        </form>
      </div>
    </dialog>
  );
}
