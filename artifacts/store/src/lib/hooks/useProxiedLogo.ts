import { useEffect, useState } from "react";
import { getProxyLogoUrl } from "@/lib/image-proxy";

/** Resizes raster store logos via wsrv.nl and falls back to the raw URL on error. */
export function useProxiedLogo(logoUrl: string | null | undefined, width = 128) {
  const [src, setSrc] = useState(() => (logoUrl ? getProxyLogoUrl(logoUrl, width) : ""));
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
    setSrc(logoUrl ? getProxyLogoUrl(logoUrl, width) : "");
  }, [logoUrl, width]);

  const onError = () => {
    if (logoUrl && src !== logoUrl) {
      setSrc(logoUrl);
    } else {
      setBroken(true);
    }
  };

  return { src, broken, onError };
}
