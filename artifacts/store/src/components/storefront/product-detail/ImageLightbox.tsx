import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
import { fill } from "../browse/layout";
import { ProxiedImage } from "./ProxiedImage";

interface LightboxImage {
  url: string;
  alt_text?: string | null;
}

const ROUND =
  "d-press flex size-11 items-center justify-center rounded-full bg-background/10 text-background transition-colors hover:bg-background/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-background";

/** Design D full-screen image viewer: ink backdrop, the photo fades between images, arrows and a counter. */
export function ImageLightbox({ images, initial, onClose }: { images: LightboxImage[]; initial: number; onClose: () => void }) {
  const { t } = useI18n();
  const [idx, setIdx] = useState(initial);
  const [shown, setShown] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const many = images.length > 1;
  const prev = () => setIdx((i) => (i - 1 + images.length) % images.length);
  const next = () => setIdx((i) => (i + 1) % images.length);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const raf = requestAnimationFrame(() => setShown(true));
    closeRef.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft") setIdx((i) => (i - 1 + images.length) % images.length);
      if (e.key === "ArrowRight") setIdx((i) => (i + 1) % images.length);
    };
    window.addEventListener("keydown", handler);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", handler);
      document.body.style.overflow = overflow;
      opener?.focus();
    };
  }, []);

  const img = images[idx];

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("StoreBrowse.product.gallery")}
      onClick={onClose}
      className={cn(
        "fixed inset-0 z-[60] flex items-center justify-center bg-foreground/95 transition-opacity duration-[220ms] ease-(--ease-d)",
        shown ? "opacity-100" : "opacity-0",
      )}
    >
      <button ref={closeRef} type="button" onClick={onClose} aria-label={t("Aria.closeLightbox")} className={cn(ROUND, "absolute top-4 right-4")}>
        <X size={20} aria-hidden />
      </button>
      {many && (
        <>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); prev(); }}
            aria-label={t("Aria.previousImage")}
            className={cn(ROUND, "absolute top-1/2 left-3 -translate-y-1/2 md:left-6")}
          >
            <ChevronLeft size={22} aria-hidden />
          </button>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); next(); }}
            aria-label={t("Aria.nextImage")}
            className={cn(ROUND, "absolute top-1/2 right-3 -translate-y-1/2 md:right-6")}
          >
            <ChevronRight size={22} aria-hidden />
          </button>
        </>
      )}
      {img && (
        <div key={idx} className="d-fade" onClick={(e) => e.stopPropagation()}>
          <ProxiedImage src={img.url} preset="lightbox" alt={img.alt_text ?? ""} className="max-h-[82vh] max-w-[88vw] rounded-lg object-contain" />
        </div>
      )}
      {many && (
        <p className="absolute bottom-6 rounded-full bg-background/10 px-3 py-1 text-sm font-medium tabular-nums text-background" aria-live="polite">
          {fill(t("StoreBrowse.product.imageCounter"), { n: idx + 1, total: images.length })}
        </p>
      )}
    </div>,
    document.body,
  );
}
