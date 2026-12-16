import { useEffect, useRef, useState } from "react";
import { Flashlight, FlashlightOff, ScanBarcode } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { dButtonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useI18n } from "@/lib/i18n/context";
import {
  startCameraBarcodeScanner,
  type CameraScannerSession,
  type ScannerErrorCode,
} from "@/lib/camera-barcode-scanner";
import { playScanSuccessFeedback } from "@/lib/scan-feedback";

interface BarcodeScannerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDetected: (code: string) => void;
  allowContinuous?: boolean;
  title?: string;
}

const COOLDOWN_MS = 1800;

export function BarcodeScannerDialog({
  open,
  onOpenChange,
  onDetected,
  allowContinuous = false,
  title,
}: BarcodeScannerDialogProps) {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const sessionRef = useRef<CameraScannerSession | null>(null);
  const lastCodeRef = useRef<{ code: string; at: number } | null>(null);

  const [starting, setStarting] = useState(false);
  const [errorCode, setErrorCode] = useState<ScannerErrorCode | null>(null);
  const [hasTorch, setHasTorch] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [continuous, setContinuous] = useState(false);
  const [lastScanned, setLastScanned] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState("");

  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;
  const continuousRef = useRef(continuous);
  continuousRef.current = continuous;

  useEffect(() => {
    if (!open) {
      sessionRef.current?.stop();
      sessionRef.current = null;
      setTorchOn(false);
      setHasTorch(false);
      setErrorCode(null);
      setLastScanned(null);
      setManualCode("");
      lastCodeRef.current = null;
      return;
    }

    let cancelled = false;
    setStarting(true);
    setErrorCode(null);

    const start = async () => {
      // Wait one frame for DialogContent portal to mount <video>.
      await new Promise((r) => requestAnimationFrame(() => r(undefined)));
      if (cancelled || !videoRef.current) return;
      try {
        const session = await startCameraBarcodeScanner({
          video: videoRef.current,
          onDetected: (code) => {
            const now = Date.now();
            if (
              lastCodeRef.current &&
              lastCodeRef.current.code === code &&
              now - lastCodeRef.current.at < COOLDOWN_MS
            ) {
              return;
            }
            lastCodeRef.current = { code, at: now };
            playScanSuccessFeedback();
            setLastScanned(code);
            onDetectedRef.current(code);
            if (!continuousRef.current) {
              onOpenChange(false);
            }
          },
        });
        if (cancelled) {
          session.stop();
          return;
        }
        sessionRef.current = session;
        setHasTorch(session.hasTorch);
      } catch (err) {
        if (cancelled) return;
        const code =
          err && typeof err === "object" && "scannerCode" in err
            ? (err as { scannerCode: ScannerErrorCode }).scannerCode
            : "camera_error";
        setErrorCode(code);
      } finally {
        if (!cancelled) setStarting(false);
      }
    };

    void start();
    return () => {
      cancelled = true;
      sessionRef.current?.stop();
      sessionRef.current = null;
    };
  }, [open, onOpenChange]);

  const toggleTorch = async () => {
    if (!sessionRef.current) return;
    const next = !torchOn;
    const ok = await sessionRef.current.setTorch(next);
    if (ok) setTorchOn(next);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = manualCode.trim();
    if (!clean) return;
    playScanSuccessFeedback();
    onDetected(clean);
    if (!continuous) {
      onOpenChange(false);
    } else {
      setManualCode("");
      setLastScanned(clean);
    }
  };

  const errorMessageKey: Record<ScannerErrorCode, string> = {
    camera_unavailable: "Admin.Barcode.cameraUnavailable",
    permission_denied: "Admin.Barcode.cameraPermissionDenied",
    no_camera: "Admin.Barcode.noCameraFound",
    camera_error: "Admin.Barcode.cameraError",
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} className="max-w-md overscroll-contain">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ScanBarcode className="h-5 w-5" aria-hidden />
            {title ?? t("Admin.Barcode.scanTitle")}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          {errorCode ? (
            <Notice tone="danger">{t(errorMessageKey[errorCode])}</Notice>
          ) : (
            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-black">
              <video
                ref={videoRef}
                className="h-full w-full object-cover"
                playsInline
                muted
                autoPlay
              />
              {/* Viewfinder framing guide */}
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 flex items-center justify-center p-8"
              >
                <div className="h-28 w-full max-w-[260px] rounded-xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.38)]" />
              </div>
              {starting && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-sm text-white">
                  {t("Admin.Barcode.startingCamera")}
                </div>
              )}
              {hasTorch && !starting && (
                <button
                  type="button"
                  onClick={toggleTorch}
                  className="absolute right-3 bottom-3 flex h-11 w-11 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur hover:bg-black/80"
                  aria-label={t(torchOn ? "Admin.Barcode.torchOff" : "Admin.Barcode.torchOn")}
                  aria-pressed={torchOn}
                >
                  {torchOn ? <FlashlightOff className="h-5 w-5" /> : <Flashlight className="h-5 w-5" />}
                </button>
              )}
            </div>
          )}

          <p className="text-center text-xs text-muted-foreground">
            {t("Admin.Barcode.scanHint")}
          </p>

          {lastScanned && (
            <Notice tone="success">
              {t("Admin.Barcode.lastScanned").replace("{code}", lastScanned)}
            </Notice>
          )}

          {allowContinuous && (
            <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
              <input
                type="checkbox"
                checked={continuous}
                onChange={(e) => setContinuous(e.target.checked)}
                className="size-4 accent-foreground"
              />
              <span>{t("Admin.Barcode.keepScanning")}</span>
            </label>
          )}

          <form onSubmit={handleManualSubmit} className="flex gap-2 border-t border-border pt-3">
            <input
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder={t("Admin.Barcode.manualPlaceholder")}
              aria-label={t("Admin.Barcode.manualPlaceholder")}
              className="min-h-11 flex-1 rounded-[10px] border border-border bg-background px-3 text-sm font-mono outline-none focus:border-primary"
            />
            <button
              type="submit"
              disabled={!manualCode.trim()}
              className={dButtonVariants({ variant: "outline" })}
            >
              {t("Admin.Barcode.useCode")}
            </button>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
