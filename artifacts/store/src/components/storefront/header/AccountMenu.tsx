import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { Heart, LogOut, Package, User } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";
import { publicUserEmail } from "@/lib/account-display";

import { dButtonVariants } from "@/components/ui/button";
export interface AccountUser {
  phone?: string | null;
  email?: string | null;
}

const ITEM =
  "flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-sm text-foreground transition-colors " +
  "hover:bg-muted focus-visible:bg-muted focus-visible:outline-none";

/**
 * Account button (md and up). Signed out it opens the sign-in dialog; signed in it opens a small
 * menu that fades in under the button and closes on Escape, on a click outside or on a choice.
 */
export function AccountMenu({
  locale,
  user,
  onSignIn,
  onSignOut,
}: {
  locale: string;
  user: AccountUser | null;
  onSignIn: () => void;
  onSignOut: () => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    if (!user) setOpen(false);
  }, [user]);

  return (
    <div className="relative hidden md:block">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => (user ? setOpen((v) => !v) : onSignIn())}
        className={dButtonVariants({ variant: "ghost", size: "iconBare" })}
        aria-label={t("Aria.account")}
        aria-haspopup={user ? "true" : undefined}
        aria-expanded={user ? open : undefined}
      >
        <User size={22} strokeWidth={1.6} aria-hidden="true" />
        {user && <span aria-hidden="true" className="absolute bottom-2 right-2 h-2 w-2 rounded-full bg-primary ring-2 ring-background" />}
      </button>
      {open && user && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div
            className={cn(
              "absolute right-0 top-full z-50 mt-2 w-60 origin-top-right rounded-xl border border-border bg-popover p-1.5 shadow-lg",
              "motion-safe:animate-[d-menu-in_160ms_var(--d-ease)_both]",
            )}
          >
            <p className="truncate px-3 pb-2 pt-1.5 text-xs text-muted-foreground">
              {user.phone?.trim() || publicUserEmail(user.email) || t("Aria.account")}
            </p>
            <Link href={`/${locale}/profile`} className={ITEM} onClick={() => setOpen(false)}>
              <Package size={16} aria-hidden="true" /> {t("Header.myOrders")}
            </Link>
            <Link href={`/${locale}/wishlist`} className={ITEM} onClick={() => setOpen(false)}>
              <Heart size={16} aria-hidden="true" /> {t("Header.wishlist")}
            </Link>
            <div className="my-1 h-px bg-border" />
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onSignOut();
              }}
              className={cn(ITEM, "text-destructive")}
            >
              <LogOut size={16} aria-hidden="true" /> {t("Header.signOut")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
