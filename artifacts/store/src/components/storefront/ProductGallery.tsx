import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type PointerEvent, type SyntheticEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
import { ProxiedImage } from "./product-detail/ProxiedImage";
import { ImageLightbox } from "./product-detail/ImageLightbox";

import { fill } from "@/lib/i18n/fill";
interface ProductImage {
  id: string;
  url: string;
  alt_text?: string | null;
  sort_order: number;
}

interface ProductGalleryProps {
  images: ProductImage[];
  /** Product title, used as the image text when an image has none. */
  title?: string;
  /** Overlay in the top-left corner, e.g. the sale badge. */
  badge?: ReactNode;
}

/** Phone and tablet frame: the first photo's own shape, kept between 4:5 (tall) and 4:3 (wide). */
const MIN_RATIO = 4 / 5;
const MAX_RATIO = 4 / 3;

const reduceMotion = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Design D product gallery (Product board). One snap-scrolling strip serves every size: on phone it is
 * swiped with dots below; on tablet and desktop the thumbnails (a row, or a column on desktop) move it.
 * With a mouse the photo zooms toward the pointer; a click or tap opens the full-screen viewer.
 * Below desktop the frame takes the first photo's shape (clamped), so a wide photo does not sit between
 * empty bands and push the title and price off the first screen; desktop keeps the square frame.
 */
export default function ProductGallery({ images, title = "", badge }: ProductGalleryProps) {
  const { t } = useI18n();
  // Preserve caller order (e.g. filterVariantImages puts dedicated variant photos before shared ones, C1).
  const sorted = images;
  const [active, setActive] = useState(0);
  const [zoom, setZoom] = useState<{ i: number; x: number; y: number } | null>(null);
  const [lightbox, setLightbox] = useState<number | null>(null);
  const [ratio, setRatio] = useState<number | null>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const frame = useRef(0);
  const firstId = sorted[0]?.id;
  const orderKey = sorted.map((img) => img.id).join(",");

  useEffect(() => {
    setActive(0);
    trackRef.current?.scrollTo?.({ left: 0 });
  }, [orderKey]);

  useEffect(() => setRatio(null), [firstId]);

  const onFirstLoad = (e: SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
    if (w > 0 && h > 0) setRatio(Math.min(MAX_RATIO, Math.max(MIN_RATIO, w / h)));
  };

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const goTo = (index: number) => {
    const next = (index + sorted.length) % sorted.length;
    setActive(next);
    const track = trackRef.current;
    track?.scrollTo?.({ left: next * track.clientWidth, behavior: reduceMotion() ? "auto" : "smooth" });
  };

  const onScroll = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const track = trackRef.current;
      if (!track || track.clientWidth === 0) return;
      setActive(Math.round(track.scrollLeft / track.clientWidth));
    });
  };

  const onPointerMove = (e: PointerEvent<HTMLButtonElement>, i: number) => {
    if (e.pointerType !== "mouse" || reduceMotion()) return;
    const box = e.currentTarget.getBoundingClientRect();
    setZoom({ i, x: ((e.clientX - box.left) / box.width) * 100, y: ((e.clientY - box.top) / box.height) * 100 });
  };

  if (sorted.length === 0) {
    return (
      <div className="flex aspect-square items-center justify-center rounded-xl bg-muted">
        <span className="text-sm text-muted-foreground">{t("Aria.noImage")}</span>
      </div>
    );
  }

  const many = sorted.length > 1;

  return (
    <section
      aria-label={t("StoreBrowse.product.gallery")}
      className={cn("flex min-w-0 flex-col gap-3", many && "lg:grid lg:grid-cols-[76px_minmax(0,1fr)] lg:items-start lg:gap-3.5")}
    >
      <div className="group relative min-w-0 lg:order-2">
        <div
          ref={trackRef}
          onScroll={onScroll}
          style={{ "--gallery-ratio": ratio ?? 1 } as CSSProperties}
          className="-mx-4 flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] md:mx-0 md:overflow-hidden md:rounded-xl [&::-webkit-scrollbar]:hidden"
        >
          {sorted.map((img, i) => {
            const zoomed = zoom?.i === i;
            return (
              <button
                key={img.id}
                type="button"
                onClick={() => setLightbox(i)}
                onPointerMove={(e) => onPointerMove(e, i)}
                onPointerLeave={() => setZoom(null)}
                aria-label={`${t("StoreBrowse.product.openImage")} · ${fill(t("StoreBrowse.product.imageCounter"), { n: i + 1, total: sorted.length })}`}
                className="relative aspect-(--gallery-ratio) w-full shrink-0 snap-center lg:aspect-square overflow-hidden bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:cursor-zoom-in"
              >
                <div
                  className={cn("h-full w-full transition-transform duration-[220ms] ease-(--ease-d)", zoomed ? "scale-[1.8]" : "scale-100")}
                  style={zoomed ? { transformOrigin: `${zoom.x}% ${zoom.y}%` } : undefined}
                >
                  <ProxiedImage
                    src={img.url}
                    preset="gallery"
                    alt={img.alt_text || title}
                    loading={i === 0 ? "eager" : "lazy"}
                    fetchPriority={i === 0 ? "high" : undefined}
                    onLoad={i === 0 ? onFirstLoad : undefined}
                    className="h-full w-full object-contain"
                  />
                </div>
              </button>
            );
          })}
        </div>

        {badge && <div className="pointer-events-none absolute top-3 left-3 md:top-4 md:left-4">{badge}</div>}

        {many && (
          <>
            {([-1, 1] as const).map((step) => (
              <button
                key={step}
                type="button"
                onClick={() => goTo(active + step)}
                aria-label={t(step < 0 ? "Aria.previousImage" : "Aria.nextImage")}
                className={cn(
                  "d-press absolute top-1/2 hidden size-11 -translate-y-1/2 items-center justify-center rounded-full bg-background/95 text-foreground shadow-md md:flex",
                  "opacity-0 transition-opacity duration-[220ms] group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  step < 0 ? "left-3" : "right-3",
                )}
              >
                {step < 0 ? <ChevronLeft size={20} aria-hidden /> : <ChevronRight size={20} aria-hidden />}
              </button>
            ))}
            <span className="pointer-events-none absolute right-3 bottom-3 rounded-full bg-foreground/70 px-2.5 py-1 text-xs font-medium tabular-nums text-background md:hidden" aria-hidden>
              {fill(t("StoreBrowse.product.imageCounter"), { n: active + 1, total: sorted.length })}
            </span>
            <div className="mt-3 flex justify-center gap-1.5 md:hidden" aria-hidden>
              {sorted.map((img, i) => (
                <span
                  key={img.id}
                  className={cn("h-1.5 rounded-full transition-[width,background-color] duration-[220ms] ease-(--ease-d)", i === active ? "w-5 bg-foreground" : "w-1.5 bg-input")}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {many && (
        <div className="hidden gap-2.5 overflow-x-auto p-0.5 [scrollbar-width:none] md:flex lg:order-1 lg:max-h-[640px] lg:flex-col lg:overflow-y-auto">
          {sorted.map((img, i) => (
            <button
              key={img.id}
              type="button"
              onClick={() => goTo(i)}
              aria-label={fill(t("StoreBrowse.product.imageN"), { n: i + 1 })}
              aria-current={i === active ? "true" : undefined}
              className={cn(
                "size-[76px] shrink-0 overflow-hidden rounded-[10px] bg-muted transition-[border-color,opacity] duration-[120ms]",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                i === active ? "border-2 border-foreground" : "border border-border opacity-80 hover:border-input hover:opacity-100",
              )}
            >
              <ProxiedImage src={img.url} preset="thumbnail" alt="" loading={i < 5 ? "eager" : "lazy"} className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}

      {lightbox !== null && <ImageLightbox images={sorted} initial={lightbox} onClose={() => setLightbox(null)} />}
    </section>
  );
}
