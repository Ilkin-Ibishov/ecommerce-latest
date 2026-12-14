import { apiFetch } from "@/lib/api-client";
import { useState, useEffect } from "react";
import { Heart } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useI18n } from "@/lib/i18n/context";
import { toastWishlist } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

interface Props {
  productId: string;
  productName?: string;
  onAuthRequired: () => void;
  className?: string;
}

export function WishlistButton({ productId, productName, onAuthRequired, className = "" }: Props) {
  const [wishlisted, setWishlisted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [checked, setChecked] = useState(false);
  const supabase = createClient();
  const { t } = useI18n();

  useEffect(() => {
    let cancelled = false;
    supabase.auth.getSession().then(async ({ data: { session } }: any) => {
      if (!session || cancelled) { setChecked(true); return; }
      try {
        const res = await apiFetch("/wishlist", {
          auth: "user",
        });
        if (res.ok) {
          const items = await res.json();
          if (!cancelled) {
            setWishlisted(items.some((i: any) => i.product_id === productId));
          }
        }
      } catch {}
      if (!cancelled) setChecked(true);
    });
    return () => { cancelled = true; };
  }, [productId]);

  const toggle = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { onAuthRequired(); return; }
    setLoading(true);
    try {
      if (wishlisted) {
        await apiFetch(`/wishlist/${productId}`, {
          method: "DELETE",
          auth: "user",
        });
        setWishlisted(false);
      } else {
        await apiFetch("/wishlist", {
          method: "POST",
          auth: "user",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ product_id: productId }),
        });
        setWishlisted(true);
        toastWishlist(t, productName ?? "");
      }
    } catch {}
    setLoading(false);
  };

  const label = t(wishlisted ? "StoreBrowse.wishlist.remove" : "StoreBrowse.wishlist.add");

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={loading || !checked}
      title={label}
      aria-label={label}
      aria-pressed={wishlisted}
      className={cn(
        "d-press flex shrink-0 items-center justify-center rounded-[10px] border border-input bg-background transition-colors hover:border-foreground disabled:opacity-50",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        className,
      )}
    >
      <Heart
        key={wishlisted ? "on" : "off"}
        size={20}
        aria-hidden
        className={cn(wishlisted ? "d-pop fill-current text-destructive" : "text-foreground")}
      />
    </button>
  );
}
