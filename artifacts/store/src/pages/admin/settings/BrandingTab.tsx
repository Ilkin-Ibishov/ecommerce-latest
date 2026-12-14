import type { ChangeEvent } from "react";
import type { ColorPalette, SiteSettings } from "@/lib/settings/context";
import { useI18n } from "@/lib/i18n/context";
import type { ValidationErrors } from "./validate-settings";
import { AssetPicker } from "./AssetPicker";
import { ColorPickerField } from "./ColorPickerField";
import { SettingsSection } from "./SettingsSection";

interface Props {
  settings: SiteSettings;
  colorHexes: Record<keyof ColorPalette, string>;
  errors: ValidationErrors;
  uploadingTarget: "logo" | "favicon" | null;
  onUpload: (target: "logo" | "favicon", e: ChangeEvent<HTMLInputElement>) => void;
  onColorChange: (key: keyof ColorPalette, hex: string) => void;
}

/** "Look" section: logo, tab icon and the shop's colours. */
export function BrandingTab({ settings, colorHexes, errors, uploadingTarget, onUpload, onColorChange }: Props) {
  const { t } = useI18n();
  return (
    <div className="space-y-6">
      <SettingsSection title={t("Admin.Settings.brandAssets")}>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <AssetPicker
            inputId="upload-logo-input"
            label={t("Admin.Settings.logoLabel")}
            hint={uploadingTarget === "logo" ? t("Admin.Settings.uploading") : t("Admin.Settings.logoHint")}
            imageUrl={settings.logo_url}
            emptyText={t("Admin.Settings.noAsset")}
            dropText={t("Admin.StockUi.settings.logoDrop")}
            disabled={uploadingTarget !== null}
            shape="wide"
            onChange={(e) => onUpload("logo", e)}
          />
          <AssetPicker
            inputId="upload-favicon-input"
            label={t("Admin.Settings.faviconLabel")}
            hint={uploadingTarget === "favicon" ? t("Admin.Settings.uploading") : t("Admin.Settings.faviconHint")}
            imageUrl={settings.favicon_url}
            emptyText={t("Admin.Settings.noAsset")}
            dropText={t("Admin.StockUi.settings.logoDrop")}
            disabled={uploadingTarget !== null}
            shape="square"
            onChange={(e) => onUpload("favicon", e)}
          />
        </div>
      </SettingsSection>

      <SettingsSection title={t("Admin.Settings.colorPalette")}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(Object.keys(colorHexes) as Array<keyof ColorPalette>).map((key) => (
            <ColorPickerField
              key={key}
              label={t(`Admin.Settings.color_${key}`)}
              hexValue={colorHexes[key]}
              onChange={(hex) => onColorChange(key, hex)}
              error={errors[`colors.${key}`]}
              fieldId={`colors.${key}`}
            />
          ))}
        </div>
      </SettingsSection>
    </div>
  );
}
