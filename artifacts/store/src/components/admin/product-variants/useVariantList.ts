import { useState, useEffect } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import type { ProductOptionTypeDto } from "./ProductOptionsPanel";
import type { RefetchVariants, VariantItem } from "./types";

export function useVariantList(productId: string, editsVariants: boolean, onVariantsChanged?: () => void) {
  const { t } = useI18n();
  const [variants, setVariants] = useState<VariantItem[]>([]);
  const [optionTypes, setOptionTypes] = useState<ProductOptionTypeDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const fetchVariants: RefetchVariants = async (cancelled, notify = false) => {
    setLoadError(null);
    try {
      const res = await adminFetch(apiUrl(`/admin/products/${productId}/variants`));
      if (cancelled?.current) return;
      if (!res?.ok) {
        setLoadError(t("Admin.Variants.loadFailed"));
        return;
      }
      const json = await res.json();
      if (cancelled?.current) return;
      setVariants(json.variants || []);
      setOptionTypes(Array.isArray(json.option_types) ? json.option_types : []);
      if (notify) onVariantsChanged?.();
    } catch {
      if (!cancelled?.current) setLoadError(t("Admin.Variants.loadFailed"));
    } finally {
      if (!cancelled?.current) setLoading(false);
    }
  };

  useEffect(() => {
    const cancelled = { current: false };
    void fetchVariants(cancelled);
    return () => { cancelled.current = true; };
  }, [productId, editsVariants]);

  return { variants, optionTypes, loading, loadError, fetchVariants };
}
