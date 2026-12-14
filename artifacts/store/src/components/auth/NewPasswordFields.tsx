import { useI18n } from "@/lib/i18n/context";

/** New password and its repeat, shown on the code screen. Locale-agnostic E2E hooks: autocomplete="new-password". */
export function NewPasswordFields({ value, confirm, onChange, onConfirmChange, required }: {
  value: string;
  confirm: string;
  onChange: (v: string) => void;
  onConfirmChange: (v: string) => void;
  required: boolean;
}) {
  const { t } = useI18n();
  const inputClass = "w-full px-4 py-3 rounded-xl border border-border bg-background focus:outline-none focus:ring-2 focus:ring-ring text-sm";
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">
        {t(required ? "PasswordLogin.newPasswordRequired" : "PasswordLogin.newPasswordOptional")}
      </p>
      <input type="password" autoComplete="new-password" value={value} required={required} maxLength={128}
        onChange={(e) => onChange(e.target.value)} placeholder={t("PasswordLogin.newPassword")}
        aria-label={t("PasswordLogin.newPassword")} className={inputClass} />
      <input type="password" autoComplete="new-password" value={confirm} required={required || value.length > 0} maxLength={128}
        onChange={(e) => onConfirmChange(e.target.value)} placeholder={t("PasswordLogin.confirmPassword")}
        aria-label={t("PasswordLogin.confirmPassword")} className={inputClass} />
      <p className="text-xs text-muted-foreground">{t("PasswordLogin.rules")}</p>
    </div>
  );
}
