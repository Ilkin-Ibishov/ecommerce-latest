import { apiFetch } from "@/lib/api-client";
import { useEffect, useState, useRef, type ChangeEvent } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { hexToHsl, hslToHex } from "@/lib/settings/color-utils";
import { invalidateSettingsCache, type SiteSettings, type ColorPalette } from "@/lib/settings/context";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useUnsavedChanges } from "@/lib/hooks/useUnsavedChanges";
import TypographyTabComponent from "./settings/TypographyTab";
import IdentityContactTab from "./settings/IdentityContactTab";
import DeliveryTab from "./settings/DeliveryTab";
import TillSettingsSection from "./settings/TillSettingsSection";
import BankSettingsSection from "./settings/BankSettingsSection";
import WhatsAppSection from "./settings/WhatsAppSection";
import { BrandingTab } from "./settings/BrandingTab";
import { SettingsShell } from "./settings/SettingsShell";
import { GiftOrdersSection } from "./settings/GiftOrdersSection";
import {
  validateSettings,
  getFirstErrorField,
  getTabForErrorField,
  type SettingsTab,
  type ValidationErrors,
} from "./settings/validate-settings";
import { useI18n } from "@/lib/i18n/context";
import { Skeleton } from "@/components/ui/skeleton";

// ─── Types ────────────────────────────────────────────────────────────────────

// "till": the owner's till limits (S6), saved on their own like the WhatsApp section.
// Team accounts and roles (#404) moved to the Team module (/admin/team, #542); settings links there.
// "gift": the gift module switches (#287), saved at once.
type Tab = SettingsTab | "till" | "gift";
const TABS: readonly Tab[] = ["branding", "identity", "typography", "delivery", "till", "gift"];
/** #709: `?tab=identity` opens a section directly (the order page links to the WhatsApp settings). */
function tabFromUrl(): Tab {
  const tab = new URLSearchParams(window.location.search).get("tab");
  return TABS.includes(tab as Tab) ? (tab as Tab) : "branding";
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function AdminSettingsPage() {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<Tab>(tabFromUrl);
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState<SiteSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingTarget, setUploadingTarget] = useState<"logo" | "favicon" | null>(null);
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [successMsg, setSuccessMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const formRef = useRef<HTMLDivElement>(null);

  // Color state (hex values for the UI)
  const [colorHexes, setColorHexes] = useState<Record<keyof ColorPalette, string>>({
    primary: "",
    secondary: "",
    accent: "",
    background: "",
    text: "",
    muted: "",
  });
  const [savedColorHexes, setSavedColorHexes] = useState<Record<keyof ColorPalette, string>>({
    primary: "",
    secondary: "",
    accent: "",
    background: "",
    text: "",
    muted: "",
  });

  const dirty = Boolean(
    settings &&
    savedSnapshot &&
    (JSON.stringify(settings) !== JSON.stringify(savedSnapshot) ||
      JSON.stringify(colorHexes) !== JSON.stringify(savedColorHexes))
  );
  // The till section keeps and saves its own form, so it reports its unsaved edits here for the leave guard.
  const [tillDirty, setTillDirty] = useState(false);
  const { confirmDiscard, dialogProps: unsavedDialogProps } = useUnsavedChanges(dirty || tillDirty);
  const selectTab = (next: Tab, proceed: () => void) => {
    const go = () => {
      setActiveTab(next);
      proceed();
    };
    // Only the till form is lost on a section change; the site settings stay in this page's state.
    if (tillDirty && next !== activeTab) confirmDiscard(go);
    else go();
  };

  useEffect(() => {
    apiFetch("/site-settings")
      .then((r) => {
        if (!r.ok) throw new Error(t("Admin.Settings.loadError"));
        return r.json();
      })
      .then((data: SiteSettings) => {
        setSettings(data);
        setSavedSnapshot(data);
        // Convert HSL colors to hex for display
        const hexes: Record<string, string> = {};
        for (const [key, hslVal] of Object.entries(data.colors ?? {})) {
          hexes[key] = hslToHex(hslVal) || "";
        }
        setColorHexes((prev) => {
          const next = { ...prev, ...hexes };
          setSavedColorHexes(next);
          return next;
        });
      })
      .catch(() => setErrorMsg(t("Admin.Settings.loadError")))
      .finally(() => setLoading(false));
  }, []);

  const handleColorChange = (key: keyof ColorPalette, hex: string) => {
    setColorHexes((prev) => ({ ...prev, [key]: hex }));
    setErrors((prev) => {
      const next = { ...prev };
      delete next[`colors.${key}`];
      if (key === "text" || key === "background") {
        delete next["colors.text"];
      }
      return next;
    });
  };

  const handleSettingsChange = (updates: Partial<SiteSettings>) => {
    setSettings((prev) => prev ? { ...prev, ...updates } : prev);
  };

  const handleAssetUpload = async (target: "logo" | "favicon", e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setSuccessMsg("");
    setErrorMsg("");
    setUploadingTarget(target);

    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await adminFetch(apiUrl(`/site-settings/upload/${target}`), {
        method: "POST",
        body: formData,
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        setErrorMsg(err?.error ?? t("Admin.Settings.uploadFailed"));
        return;
      }
      const data = (await res.json()) as { url?: string };
      if (data?.url) {
        invalidateSettingsCache();
        const urlField = target === "logo" ? "logo_url" : "favicon_url";
        setSettings((prev) => (prev ? { ...prev, [urlField]: data.url ?? null } : prev));
        setSuccessMsg(t("Admin.Settings.uploadSuccess"));
      }
    } catch {
      setErrorMsg(t("Admin.Settings.uploadFailed"));
    } finally {
      setUploadingTarget(null);
    }
  };

  const handleSave = async () => {
    if (!settings) return;

    setSuccessMsg("");
    setErrorMsg("");

    // Build updated colors from valid 6-digit hex inputs
    const updatedColors: Partial<ColorPalette> = {};
    for (const [key, hex] of Object.entries(colorHexes)) {
      if (/^[0-9a-fA-F]{6}$/.test(hex)) {
        const hsl = hexToHsl(`#${hex}`);
        if (hsl) {
          updatedColors[key as keyof ColorPalette] = hsl;
        }
      }
    }

    const normalizedContact = settings.contact
      ? { ...settings.contact, phone: (settings.contact.phone ?? "").replace(/\s+/g, "") }
      : settings.contact;

    const payload: SiteSettings = {
      ...settings,
      contact: normalizedContact,
      colors: { ...settings.colors, ...updatedColors },
    };

    // Client-side validation (including color hex completeness and contrast)
    const validationErrors = validateSettings(payload, colorHexes, {
      formatLowContrast: (ratio) => t("Admin.Settings.lowTextContrast").replace("{ratio}", ratio.toFixed(2)),
      t,
    });
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      const firstField = getFirstErrorField(validationErrors);
      setErrorMsg(firstField ? validationErrors[firstField] : t("Admin.Settings.saveFailed"));
      if (firstField) {
        setActiveTab(getTabForErrorField(firstField));
        setTimeout(() => {
          const el = formRef.current?.querySelector(`[data-field="${firstField}"]`);
          el?.scrollIntoView?.({ behavior: "smooth", block: "center" });
        }, 0);
      }
      return;
    }

    setErrors({});
    setSaving(true);

    try {
      const res = await adminFetch(apiUrl("/site-settings"), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as {
          error?: string;
          details?: Record<string, string>;
        } | null;
        const details = err?.details && typeof err.details === "object" ? err.details : null;
        if (details && Object.keys(details).length > 0) {
          setErrors(details);
          const detailSummary = Object.entries(details).map(([k, v]) => `${k}: ${v}`).join("; ");
          setErrorMsg(`${err?.error || t("Admin.Settings.saveFailed")}: ${detailSummary}`);
          const firstField = getFirstErrorField(details);
          if (firstField) {
            setActiveTab(getTabForErrorField(firstField));
          }
        } else {
          setErrorMsg(err?.error || t("Admin.Settings.saveFailed"));
        }
        return;
      }
      const updated = await res.json();
      invalidateSettingsCache();
      setSettings(updated);
      setSavedSnapshot(updated);
      if (updated?.colors) {
        const synced: Record<string, string> = {};
        for (const [key, hslVal] of Object.entries(updated.colors)) {
          synced[key] = hslToHex(String(hslVal)) || "";
        }
        setColorHexes((prev) => {
          const next = { ...prev, ...synced };
          setSavedColorHexes(next);
          return next;
        });
      } else {
        setSavedColorHexes(colorHexes);
      }
      setSuccessMsg(t("Admin.Settings.savedSuccess"));
      setTimeout(() => setSuccessMsg(""), 3000);
    } catch {
      setErrorMsg(t("Admin.Settings.networkError"));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true">
        <Skeleton className="h-9 w-48 rounded-[10px]" />
        <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
          <Skeleton className="h-56 rounded-2xl" />
          <Skeleton className="h-96 rounded-2xl" />
        </div>
      </div>
    );
  }

  const sections: { value: Tab; label: string; hint: string }[] = [
    { value: "branding", label: t("Admin.Settings.tabBranding"), hint: t("Admin.StockUi.settings.hintBranding") },
    { value: "identity", label: t("Admin.Settings.tabIdentity"), hint: t("Admin.StockUi.settings.hintIdentity") },
    { value: "typography", label: t("Admin.Settings.tabTypography"), hint: t("Admin.StockUi.settings.hintTypography") },
    { value: "delivery", label: t("Admin.Settings.tabDelivery"), hint: t("Admin.StockUi.settings.hintDelivery") },
    { value: "till", label: t("Admin.Settings.tabTill"), hint: t("Admin.StockUi.settings.hintTill") },
    { value: "gift", label: t("Admin.GiftOrders.tab"), hint: t("Admin.GiftOrders.tabHint") },
  ];
  const links = [
    { href: "/admin/team", label: t("Admin.Settings.tabStaff"), hint: t("Admin.StockUi.settings.hintStaff") },
    { href: "/admin/domain", label: t("Admin.Domain.title"), hint: t("Admin.Domain.settingsHint") },
  ];

  return (
    <SettingsShell<Tab>
      containerRef={formRef}
      sections={sections}
      links={links}
      active={activeTab}
      onSelect={selectTab}
      selfSaving={activeTab === "till" || activeTab === "gift"}
      dirty={dirty}
      saving={saving}
      onSave={handleSave}
      successMsg={successMsg}
      errorMsg={errorMsg}
    >
      {activeTab === "branding" && settings && (
        <BrandingTab
          settings={settings}
          colorHexes={colorHexes}
          errors={errors}
          uploadingTarget={uploadingTarget}
          onUpload={(target, e) => void handleAssetUpload(target, e)}
          onColorChange={handleColorChange}
          onThemeChange={(storefront_theme) => handleSettingsChange({ storefront_theme })}
        />
      )}

      {/* Identity & Contact Tab */}
      {activeTab === "identity" && settings && (
        <IdentityContactTab
          settings={settings}
          onChange={handleSettingsChange}
          errors={errors}
        />
      )}

      {/* Typography Tab */}
      {activeTab === "typography" && settings && (
        <TypographyTabComponent
          settings={settings}
          onChange={handleSettingsChange}
          errors={errors}
        />
      )}

      {/* Delivery Tab */}
      {activeTab === "delivery" && settings && (
        <DeliveryTab
          settings={settings}
          onChange={handleSettingsChange}
          errors={errors}
        />
      )}

      {/* Messaging: saved on its own, apart from the settings form */}
      {activeTab === "identity" && <WhatsAppSection />}
      {activeTab === "till" && <><TillSettingsSection onDirtyChange={setTillDirty} /><BankSettingsSection /></>}
      {activeTab === "gift" && <GiftOrdersSection />}

      <ConfirmDialog {...unsavedDialogProps} />
    </SettingsShell>
  );
}
