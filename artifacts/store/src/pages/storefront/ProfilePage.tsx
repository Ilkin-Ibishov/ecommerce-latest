import { apiFetch } from "@/lib/api-client";
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { createClient } from "@/lib/supabase/client";
import { LoginModal } from "@/components/auth/LoginModal";
import { useProfile } from "@/lib/hooks/useProfile";
import { useI18n } from "@/lib/i18n/context";
import { OrderCard } from "@/components/storefront/profile/OrderCard";
import { InlineEditor } from "@/components/storefront/profile/InlineEditor";
import { AccountNav, type AccountTab } from "@/components/storefront/profile/AccountNav";
import { AccountSkeleton } from "@/components/storefront/profile/AccountSkeleton";
import { EmptyState } from "@/components/storefront/states/EmptyState";
import { useDelayedFlag } from "@/lib/hooks/useDelayedFlag";
import { Package, UserRound } from "lucide-react";

import { dButtonVariants } from "@/components/ui/button";
export default function ProfilePage({ locale }: { locale: string }) {
  const [user, setUser] = useState<any>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [showLogin, setShowLogin] = useState(false);
  const [pageLoading, setPageLoading] = useState(true);
  const supabase = createClient();
  const { profile, loading: profileLoading, updateProfile } = useProfile();
  const { t } = useI18n();
  const [tab, setTab] = useState<AccountTab>("orders");
  const showSkeleton = useDelayedFlag(pageLoading);
  const showOrdersSkeleton = useDelayedFlag(ordersLoading);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }: any) => {
      setUser(data.user ?? null);
      setPageLoading(false);
      if (data.user) loadOrders();
      else setOrdersLoading(false);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_: any, session: any) => {
      setUser(session?.user ?? null);
      if (session?.user) loadOrders();
      else { setOrders([]); setOrdersLoading(false); }
    });
    return () => subscription.unsubscribe();
  }, []);

  const loadOrders = async () => {
    setOrdersLoading(true);
    try {
      const res = await apiFetch("/profile/orders", {
        auth: "user",
      });
      if (res.ok) setOrders(await res.json());
    } catch {}
    setOrdersLoading(false);
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    setUser(null);
    setOrders([]);
  };

  if (pageLoading) {
    return <div className="min-h-[60vh]" aria-busy="true">{showSkeleton && <AccountSkeleton variant="page" />}</div>;
  }

  if (!user) {
    return (
      <>
        <EmptyState as="h1" icon={UserRound} title={t("Profile.signInTitle")} message={t("Profile.signInPrompt")}>
          <button type="button" onClick={() => setShowLogin(true)} className={dButtonVariants({ size: "touch", className: "w-full px-6 sm:w-auto" })}>
            {t("Profile.signInButton")}
          </button>
        </EmptyState>
        <LoginModal open={showLogin} onClose={() => setShowLogin(false)} onSuccess={() => {}} />
      </>
    );
  }

  const displayName = profile?.full_name || profile?.phone || user?.phone || user?.email || "there";
  const phone = profile?.phone ?? user?.phone ?? "";

  return (
    <div className="mx-auto grid w-full max-w-[1296px] grid-cols-1 gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-14 lg:px-8 lg:py-10">
      <AccountNav
        name={displayName}
        phone={phone}
        tab={tab}
        onTab={setTab}
        ordersCount={ordersLoading ? null : orders.length}
        locale={locale}
        onSignOut={handleSignOut}
      />

      <div
        key={tab}
        role="tabpanel"
        id={`account-panel-${tab}`}
        aria-labelledby={`account-tab-${tab}`}
        className="d-fade flex min-w-0 flex-col gap-6"
      >
        {tab === "orders" && (
          <>
            <div className="flex items-baseline justify-between gap-4">
              <h1 className="text-[26px] font-semibold tracking-tight text-ink sm:text-[32px]">{t("Profile.myOrders")}</h1>
              {!ordersLoading && orders.length > 0 && (
                <span className="tabular text-sm text-muted-foreground">{t("StoreBuy.account.ordersCount").replace("{count}", String(orders.length))}</span>
              )}
            </div>
            {ordersLoading ? (
              <div aria-busy="true">{showOrdersSkeleton && <AccountSkeleton variant="orders" />}</div>
            ) : orders.length === 0 ? (
              <EmptyState variant="panel" icon={Package} title={t("Profile.noOrders")} message={t("StoreBuy.account.noOrdersHint")} className="max-w-none rounded-2xl bg-muted">
                <Link href={`/${locale}/products`} className={dButtonVariants({ size: "touch", className: "w-full px-6 sm:w-auto" })}>{t("Profile.startShopping")}</Link>
              </EmptyState>
            ) : (
              <div className="-mx-4 flex flex-col gap-2.5 bg-muted px-4 py-3 sm:mx-0 sm:gap-0 sm:border-t sm:border-border sm:bg-transparent sm:p-0">
                {orders.map((order, i) => (
                  <OrderCard key={order.id} order={order} locale={locale} index={i} />
                ))}
              </div>
            )}
          </>
        )}

        {tab === "profile" && (
          <section aria-labelledby="account-profile-title" className="flex max-w-[520px] flex-col gap-5">
            <h1 id="account-profile-title" className="text-[26px] font-semibold tracking-tight text-ink sm:text-[32px]">{t("Profile.personalInfo")}</h1>
            {profileLoading ? <AccountSkeleton variant="fields" /> : (
              <div className="flex flex-col">
                <InlineEditor label={t("Profile.phoneNumber")} value={phone} readOnly />
                <InlineEditor
                  label={t("Profile.fullName")}
                  value={profile?.full_name ?? ""}
                  placeholder={t("Profile.addName")}
                  onSave={(v) => updateProfile({ full_name: v })}
                />
              </div>
            )}
          </section>
        )}

        {tab === "address" && (
          <section aria-labelledby="account-address-title" className="flex max-w-[520px] flex-col gap-5">
            <h1 id="account-address-title" className="text-[26px] font-semibold tracking-tight text-ink sm:text-[32px]">{t("Profile.defaultAddress")}</h1>
            {profileLoading ? <AccountSkeleton variant="fields" /> : (
              <div className="flex flex-col gap-3 rounded-2xl border border-border p-5">
                <InlineEditor
                  label={t("Profile.addressLabel")}
                  value={profile?.default_address ?? ""}
                  placeholder={t("Profile.addressPlaceholder")}
                  multiline
                  onSave={(v) => updateProfile({ default_address: v })}
                />
                <p className="text-[13px] leading-relaxed text-muted-foreground">{t("Profile.addressNote")}</p>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
