import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { cn } from "@/lib/utils";
import { getProxyLogoUrl } from "@/lib/image-proxy";

/**
 * The shop's mark: its logo when it has one, otherwise a small accent dot and the shop name
 * (design D header). When the uploaded logo is a compact/square mark (aspect ratio <= 1.5),
 * the shop name is shown beside it so visitors always recognize the store without duplicating
 * wide horizontal wordmark logos.
 */
export function HeaderBrand({
  locale,
  storeName,
  logoUrl,
  className,
  onNavigate,
}: {
  locale: string;
  storeName: string;
  logoUrl?: string | null;
  className?: string;
  onNavigate?: () => void;
}) {
  const imgRef = useRef<HTMLImageElement>(null);
  const [isCompactMark, setIsCompactMark] = useState(false);
  const [imgSrc, setImgSrc] = useState(() => (logoUrl ? getProxyLogoUrl(logoUrl, 128) : ""));

  const inspectLogoRatio = (img: HTMLImageElement | null) => {
    if (!img || !img.naturalHeight) return;
    setIsCompactMark(img.naturalWidth / img.naturalHeight <= 1.5);
  };

  useEffect(() => {
    setIsCompactMark(false);
    setImgSrc(logoUrl ? getProxyLogoUrl(logoUrl, 128) : "");
    if (imgRef.current?.complete) inspectLogoRatio(imgRef.current);
  }, [logoUrl]);

  return (
    <Link
      href={`/${locale}`}
      onClick={onNavigate}
      className={cn(
        "flex min-w-0 shrink items-center gap-2.5 rounded-[10px] py-1 text-foreground",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        className,
      )}
    >
      {logoUrl ? (
        <>
          <img
            ref={imgRef}
            src={imgSrc}
            alt={isCompactMark ? "" : storeName}
            width={160}
            height={40}
            onLoad={(e) => inspectLogoRatio(e.currentTarget)}
            onError={() => { if (imgSrc !== logoUrl) setImgSrc(logoUrl); }}
            className="h-9 w-auto max-w-[42vw] shrink-0 rounded-lg object-contain sm:h-10 md:max-w-[200px]"
          />
          {isCompactMark && (
            <span data-store-brand="" className="truncate text-lg font-semibold tracking-[-0.03em] md:text-[21px]">
              {storeName}
            </span>
          )}
        </>
      ) : (
        <>
          <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full bg-primary" />
          <span data-store-brand="" className="truncate text-lg font-semibold tracking-[-0.03em] md:text-[22px]">{storeName}</span>
        </>
      )}
    </Link>
  );
}
