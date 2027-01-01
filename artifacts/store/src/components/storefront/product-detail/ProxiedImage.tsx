import { useEffect, useState, type SyntheticEvent } from "react";
import { getProxyUrl } from "@/lib/image-proxy";

/**
 * Renders an image through the wsrv.nl proxy at the size the place needs, and falls back to the raw
 * URL if the proxy fails.
 */
export function ProxiedImage({ src, preset, alt, className, loading, fetchPriority, onLoad }: {
  src: string;
  preset: "thumbnail" | "gallery" | "lightbox";
  alt: string;
  className?: string;
  loading?: "lazy" | "eager";
  fetchPriority?: "high" | "low" | "auto";
  onLoad?: (e: SyntheticEvent<HTMLImageElement>) => void;
}) {
  const [imgSrc, setImgSrc] = useState(() => getProxyUrl(src, preset));

  useEffect(() => {
    setImgSrc(getProxyUrl(src, preset));
  }, [src, preset]);

  return (
    <img
      src={imgSrc}
      alt={alt}
      className={className}
      loading={loading}
      fetchPriority={fetchPriority}
      onLoad={onLoad}
      onError={() => { if (imgSrc !== src) setImgSrc(src); }}
      draggable={false}
    />
  );
}
