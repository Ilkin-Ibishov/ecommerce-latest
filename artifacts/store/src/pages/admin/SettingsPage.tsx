import { apiFetch } from "@/lib/api-client";
import { useEffect, useId, useState, useRef, type ChangeEvent } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { hexToHsl, hslToHex } from "@/lib/settings/color-utils";
import type { SiteSettings, ColorPalette } from "@/lib/settings/context";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useUnsavedChanges } from "@/lib/hooks/useUnsavedChanges";
import TypographyTabComponent from "./settings/TypographyTab";
import IdentityContactTab from "./settings/IdentityContactTab";
import DeliveryTab from "./settings/DeliveryTab";
import TillSettingsSection from "./settings/TillSettingsSection";
import BankSettingsSection from "./settings/BankSettingsSection";
import WhatsAppSection from "./settings/WhatsAppSection";
import {
  validateSettings,
  getFirstErrorField,
  getTabForErrorField,
  type SettingsTab,
  type ValidationErrors,
} from "./settings/validate-settings";
import { useI18n } from "@/lib/i18n/context";

// ─── Types ────────────────────────────────────────────────────────────────────

// "till": the owner's till limits (S6), saved on their own like the WhatsApp section.
type Tab = SettingsTab | "till";

// ─── Sub-components ───────────────────────────────────────────────────────────

function TabButton({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
        active
          ? "bg-primary text-primary-foreground"
          : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
      }`}
    >
      {label}
    </button>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-card border border-border rounded-xl p-5 space-y-4">
      <h2 className="font-semibold text-base border-b border-border pb-2">{title}</h2>
      {children}
    </div>
  );
}

function ColorPickerField({
  label,
  hexValue,
  onChange,
  error,
  fieldId,
}: {
  label: string;
  hexValue: string;
  onChange: (hex: string) => void;
  error?: string;
  fieldId?: string;
}) {
  const { t } = useI18n();
  const inputId = useId();
  const isValid = hexValue.length === 0 || /^[0-9a-fA-F]{6}$/.test(hexValue);
  const hasError = Boolean(error) || !isValid;
  const previewColor = /^[0-9a-fA-F]{6}$/.test(hexValue) ? `#${hexValue}` : "#cccccc";

  return (
    <div className="space-y-1" data-field={fieldId}>
      <label htmlFor={inputId} className="block text-sm font-medium capitalize">{label}</label>
      <div className="flex items-center gap-2">
        <div
          className="w-10 h-10 rounded-lg border border-border flex-shrink-0"
          style={{ backgroundColor: previewColor }}
          aria-label={t("Admin.Settings.colorPreview").replace("{color}", label)}
        />
        <div className="flex items-center gap-1 flex-1">
          <span className="text-sm text-muted-foreground">#</span>
          <input
            id={inputId}
            type="text"
            aria-label={label}
            aria-invalid={hasError ? "true" : "false"}
            aria-describedby={hasError && fieldId ? `${fieldId}-err` : undefined}
            value={hexValue}
            onChange={(e) => onChange(e.target.value.replace(/[^0-9a-fA-F]/g, "").slice(0, 6))}
            maxLength={6}
            placeholder="000000"
            className={`w-full px-3 py-2 rounded-lg border text-sm font-mono focus:outline-none focus:ring-2 focus:ring-ring ${
              hasError ? "border-destructive" : "border-border"
            } bg-background`}
          />
        </div>
      </div>
      {hasError && (
        <p id={fieldId ? `${fieldId}-err` : undefined} className="text-destructive text-xs">{error || t("Admin.Settings.invalidHexColor")}</p>
      )}
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function AdminSettingsPage() {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<Tab>("branding");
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
  const { dialogProps: unsavedDialogProps } = useUnsavedChanges(dirty);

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
      <div className="p-6 flex items-center justify-center">
        <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" />
      </div>
    );
  }

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6" ref={formRef}>
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("Admin.Settings.title")}</h1>
        <button
          onClick={handleSave}
          disabled={saving}
          className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:opacity-90 disabled:opacity-50"
        >
          {saving ? t("Admin.Common.saving") : t("Admin.Settings.saveChanges")}
        </button>
      </div>

      {successMsg && (
        <div className="bg-green-50 border border-green-200 text-green-800 px-4 py-2 rounded-lg text-sm">
          {successMsg}
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="bg-destructive/10 border border-destructive/20 text-destructive px-4 py-2 rounded-lg text-sm">
          {errorMsg}
        </div>
      )}

      {/* Tabs */}
      <div role="tablist" className="flex gap-2 border-b border-border pb-2">
        <TabButton active={activeTab === "branding"} label={t("Admin.Settings.tabBranding")} onClick={() => setActiveTab("branding")} />
        <TabButton active={activeTab === "identity"} label={t("Admin.Settings.tabIdentity")} onClick={() => setActiveTab("identity")} />
        <TabButton active={activeTab === "typography"} label={t("Admin.Settings.tabTypography")} onClick={() => setActiveTab("typography")} />
        <TabButton active={activeTab === "delivery"} label={t("Admin.Settings.tabDelivery")} onClick={() => setActiveTab("delivery")} />
        <TabButton active={activeTab === "till"} label={t("Admin.Settings.tabTill")} onClick={() => setActiveTab("till")} />
      </div>

      {/* Branding Tab */}
      {activeTab === "branding" && settings && (
        <div className="space-y-6">
          <Section title={t("Admin.Settings.brandAssets")}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-3">
                <label htmlFor="upload-logo-input" className="block text-sm font-medium">
                  {t("Admin.Settings.logoLabel")}
                </label>
                <div className="h-20 w-48 rounded-lg border border-border bg-muted/30 flex items-center justify-center overflow-hidden p-2">
                  {settings.logo_url ? (
                    <img src={settings.logo_url} alt={t("Admin.Settings.logoLabel")} className="max-h-full max-w-full object-contain" />
                  ) : (
                    <span className="text-xs text-muted-foreground">{t("Admin.Settings.noAsset")}</span>
                  )}
                </div>
                <input
                  id="upload-logo-input"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/avif"
                  disabled={uploadingTarget !== null}
                  onChange={(e) => void handleAssetUpload("logo", e)}
                  className="block w-full text-xs text-muted-foreground file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-border file:text-xs file:font-medium file:bg-background hover:file:bg-muted"
                />
                <p className="text-xs text-muted-foreground">
                  {uploadingTarget === "logo" ? t("Admin.Settings.uploading") : t("Admin.Settings.logoHint")}
                </p>
              </div>

              <div className="space-y-3">
                <label htmlFor="upload-favicon-input" className="block text-sm font-medium">
                  {t("Admin.Settings.faviconLabel")}
                </label>
                <div className="h-20 w-20 rounded-lg border border-border bg-muted/30 flex items-center justify-center overflow-hidden p-2">
                  {settings.favicon_url ? (
                    <img src={settings.favicon_url} alt={t("Admin.Settings.faviconLabel")} className="h-10 w-10 object-contain" />
                  ) : (
                    <span className="text-xs text-muted-foreground text-center">{t("Admin.Settings.noAsset")}</span>
                  )}
                </div>
                <input
                  id="upload-favicon-input"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/avif"
                  disabled={uploadingTarget !== null}
                  onChange={(e) => void handleAssetUpload("favicon", e)}
                  className="block w-full text-xs text-muted-foreground file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-border file:text-xs file:font-medium file:bg-background hover:file:bg-muted"
                />
                <p className="text-xs text-muted-foreground">
                  {uploadingTarget === "favicon" ? t("Admin.Settings.uploading") : t("Admin.Settings.faviconHint")}
                </p>
              </div>
            </div>
          </Section>

          <Section title={t("Admin.Settings.colorPalette")}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {(Object.keys(colorHexes) as Array<keyof ColorPalette>).map((key) => (
                <ColorPickerField
                  key={key}
                  label={t(`Admin.Settings.color_${key}`)}
                  hexValue={colorHexes[key]}
                  onChange={(hex) => handleColorChange(key, hex)}
                  error={errors[`colors.${key}`]}
                  fieldId={`colors.${key}`}
                />
              ))}
            </div>
          </Section>
        </div>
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
      {activeTab === "till" && <><TillSettingsSection /><BankSettingsSection /></>}

      <ConfirmDialog {...unsavedDialogProps} />
    </div>
  );
}
