import { Camera, Sparkles } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { generateStoreBarcode } from "@/lib/barcode-api";

export function BarcodeInputButtons({
  onScanClick,
  onGenerated,
}: {
  onScanClick: () => void;
  onGenerated: (barcode: string) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <button
        type="button"
        onClick={onScanClick}
        aria-label={t("Admin.Barcode.scanButton")}
        className="inline-flex items-center justify-center px-2 max-md:min-w-10 rounded border border-border bg-background hover:bg-muted"
      >
        <Camera size={14} />
      </button>
      <button
        type="button"
        onClick={async () => {
          const res = await generateStoreBarcode().catch(() => null);
          if (res?.barcode) onGenerated(res.barcode);
        }}
        aria-label={t("Admin.Barcode.generateCode")}
        title={t("Admin.Barcode.generateCode")}
        className="inline-flex items-center justify-center px-2 max-md:min-w-10 rounded border border-border bg-background hover:bg-muted"
      >
        <Sparkles size={14} />
      </button>
    </>
  );
}
