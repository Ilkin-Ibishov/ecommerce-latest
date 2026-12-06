import { useEffect } from "react";
import { useCart } from "@/lib/cart/context";
import { useI18n } from "@/lib/i18n/context";
import { toast } from "@/hooks/use-toast";

export function CartLoadNotice() {
  const { removedOnLoadCount, clearRemovedOnLoad } = useCart();
  const { t } = useI18n();

  useEffect(() => {
    if (removedOnLoadCount > 0) {
      toast({
        description: t("Toast.cartItemsRemoved"),
        variant: "destructive",
      });
      clearRemovedOnLoad();
    }
  }, [removedOnLoadCount, clearRemovedOnLoad, t]);

  return null;
}
