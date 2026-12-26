import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { readErrorText } from "@/lib/supabase/read-error";
import { selectAdminBanners, selectBannerProductOptions } from "@/lib/queries/admin-reads";
import { adminJson } from "@/lib/admin-fetch";
import { apiUrl } from "@/lib/api";
import { useI18n } from "@/lib/i18n/context";
import type { Banner, BannerProductOption } from "./banner-helpers";

export type BannerPayload = Omit<Banner, "id">;

export function useBannersData() {
  const { t } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;
  const [banners, setBanners] = useState<Banner[]>([]);
  const [products, setProducts] = useState<BannerProductOption[]>([]);
  const [productsLoading, setProductsLoading] = useState(true);
  const [productsError, setProductsError] = useState("");
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState("");
  const [reordering, setReordering] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const productsBySlug = useMemo(
    () => new Map(products.map((p) => [p.slug, p])),
    [products],
  );

  const load = useCallback(async (opts?: { preserveError?: boolean }) => {
    try {
      const supabase = createClient();
      const { data, error: loadErr } = await selectAdminBanners(supabase);
      if (loadErr) {
        setPageError(readErrorText(loadErr, tRef.current("Admin.Common.error")));
        return;
      }
      if (!opts?.preserveError) setPageError("");
      setBanners(data ?? []);
    } catch (e: unknown) {
      setPageError(readErrorText(e, tRef.current("Admin.Common.error")));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadProducts = useCallback(async () => {
    setProductsLoading(true);
    try {
      const supabase = createClient();
      const { data, error: loadErr } = await selectBannerProductOptions(supabase);
      if (loadErr) {
        setProductsError(tRef.current("Admin.Banners.productsLoadFailed"));
        return;
      }
      setProductsError("");
      setProducts(Array.isArray(data) ? data : []);
    } catch {
      setProductsError(tRef.current("Admin.Banners.productsLoadFailed"));
    } finally {
      setProductsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    void loadProducts();
  }, [load, loadProducts]);

  const runMutation = useCallback(
    async (
      task: () => Promise<void>,
      opts?: { alwaysReload?: boolean; onFinally?: () => void },
    ) => {
      setPageError("");
      try {
        await task();
        if (!opts?.alwaysReload) await load();
      } catch (e: unknown) {
        setPageError(e instanceof Error ? e.message : tRef.current("Admin.Common.error"));
      } finally {
        if (opts?.alwaysReload) await load({ preserveError: true });
        opts?.onFinally?.();
      }
    },
    [load],
  );

  const saveBanner = useCallback(async (editingId: string | null, payload: BannerPayload) => {
    await adminJson(apiUrl(editingId ? `/admin/banners/${editingId}` : "/admin/banners"), {
      method: editingId ? "PATCH" : "POST",
      body: JSON.stringify(payload),
    });
    setPageError("");
    await load();
  }, [load]);

  const deleteBanner = useCallback(async (id: string) => {
    setDeletingId(id);
    await runMutation(
      () => adminJson(apiUrl(`/admin/banners/${id}`), { method: "DELETE" }).then(() => undefined),
      { onFinally: () => setDeletingId(null) },
    );
  }, [runMutation]);

  const toggleActive = useCallback(async (b: Banner) => {
    if (togglingId || reordering) return;
    setTogglingId(b.id);
    await runMutation(
      () => adminJson(apiUrl(`/admin/banners/${b.id}`), {
        method: "PATCH",
        body: JSON.stringify({ ...b, active: !b.active }),
      }).then(() => undefined),
      { onFinally: () => setTogglingId(null) },
    );
  }, [reordering, runMutation, togglingId]);

  const moveBanner = useCallback(async (index: number, direction: -1 | 1) => {
    if (reordering || togglingId) return;
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= banners.length) return;
    const reordered = [...banners];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);
    const updates = reordered
      .map((banner, pos) => ({ banner, nextOrder: pos }))
      .filter(({ banner, nextOrder }) => banner.sort_order !== nextOrder);
    if (updates.length === 0) return;

    setReordering(true);
    await runMutation(
      async () => {
        await Promise.all(
          updates.map(({ banner, nextOrder }) =>
            adminJson(apiUrl(`/admin/banners/${banner.id}`), {
              method: "PATCH",
              body: JSON.stringify({ ...banner, sort_order: nextOrder }),
            }),
          ),
        );
      },
      { alwaysReload: true, onFinally: () => setReordering(false) },
    );
  }, [banners, reordering, runMutation, togglingId]);

  return {
    banners,
    products,
    productsBySlug,
    productsLoading,
    productsError,
    loading,
    pageError,
    setPageError,
    reordering,
    togglingId,
    deletingId,
    load,
    saveBanner,
    deleteBanner,
    toggleActive,
    moveBanner,
  };
}
