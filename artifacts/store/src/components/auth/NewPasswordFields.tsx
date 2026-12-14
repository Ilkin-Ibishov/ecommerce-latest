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
  const inputClass = "h-[52px] w-full rounded-[10px] border border-input bg-background px-4 text-base text-ink placeholder:text-subtle transition-colors duration-[120ms] focus:border-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/30";
  return (
    <div className="space-y-2.5">
      <p className="text-sm text-muted-foreground">
        {t(required ? "PasswordLogin.newPasswordRequired" : "PasswordLogin.newPasswordOptional")}
      </p>
      <input type="password" autoComplete="new-password" value={value} required={required} maxLength={128}
        onChange={(e) => onChange(e.target.value)} placeholder={t("PasswordLogin.newPassword")}
        aria-label={t("PasswordLogin.newPassword")} className={inputClass} />
      <input type="password" autoComplete="new-password" value={confirm} required={required || value.length > 0} maxLength={128}
        onChange={(e) => onConfirmChange(e.target.value)} placeholder={t("PasswordLogin.confirmPassword")}
        aria-label={t("PasswordLogin.confirmPassword")} className={inputClass} />
      <p className="text-[13px] leading-relaxed text-muted-foreground">{t("PasswordLogin.rules")}</p>
    </div>
  );
}
