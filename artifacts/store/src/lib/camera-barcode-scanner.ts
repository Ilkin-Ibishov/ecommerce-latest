// Camera barcode scanner helper: native BarcodeDetector (Android Chrome) with dynamic
// pure-JS @zxing/browser fallback (iOS Safari, Firefox) so CSP needs no wasm-unsafe-eval.

export type ScannerErrorCode =
  | "camera_unavailable"
  | "permission_denied"
  | "no_camera"
  | "camera_error";

export interface CameraScannerSession {
  hasTorch: boolean;
  setTorch: (on: boolean) => Promise<boolean>;
  stop: () => void;
}

const TARGET_FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "qr_code"] as const;

interface NativeBarcodeDetector {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue?: string }>>;
}

interface NativeBarcodeDetectorCtor {
  new (opts?: { formats?: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
}

function mapCameraError(err: unknown): ScannerErrorCode {
  if (err && typeof err === "object" && "name" in err) {
    const name = String((err as { name: unknown }).name);
    if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
      return "permission_denied";
    }
    if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") {
      return "no_camera";
    }
  }
  return "camera_error";
}

function getTorchCapability(track: MediaStreamTrack | undefined): boolean {
  if (!track || typeof track.getCapabilities !== "function") return false;
  try {
    const caps = track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
    return Boolean(caps.torch);
  } catch {
    return false;
  }
}

export async function startCameraBarcodeScanner(options: {
  video: HTMLVideoElement;
  onDetected: (code: string) => void;
}): Promise<CameraScannerSession> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw Object.assign(new Error("Camera unavailable"), { scannerCode: "camera_unavailable" as ScannerErrorCode });
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });
  } catch (err) {
    throw Object.assign(err instanceof Error ? err : new Error("Camera error"), {
      scannerCode: mapCameraError(err),
    });
  }

  const videoTrack = stream.getVideoTracks()[0];
  const hasTorch = getTorchCapability(videoTrack);
  let stopped = false;
  let timerId: number | null = null;
  let zxingStop: (() => void) | null = null;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
    zxingStop?.();
    zxingStop = null;
    for (const track of stream.getTracks()) {
      track.stop();
    }
    options.video.srcObject = null;
  };

  const setTorch = async (on: boolean): Promise<boolean> => {
    if (!videoTrack || !hasTorch) return false;
    try {
      await videoTrack.applyConstraints({
        advanced: [{ torch: on } as unknown as MediaTrackConstraintSet],
      });
      return true;
    } catch {
      return false;
    }
  };

  try {
    options.video.srcObject = stream;
    options.video.playsInline = true;
    options.video.muted = true;
    await options.video.play();

    const NativeCtor = (window as unknown as { BarcodeDetector?: NativeBarcodeDetectorCtor }).BarcodeDetector;
    let useNative = false;
    let nativeFormats: string[] = [...TARGET_FORMATS];

    if (typeof NativeCtor === "function") {
      try {
        const supported = await NativeCtor.getSupportedFormats?.();
        if (!supported || supported.length > 0) {
          if (supported) {
            nativeFormats = TARGET_FORMATS.filter((f) => supported.includes(f));
          }
          useNative = nativeFormats.length > 0;
        }
      } catch {
        useNative = false;
      }
    }

    if (useNative && NativeCtor) {
      const detector = new NativeCtor({ formats: nativeFormats });
      const tick = async () => {
        if (stopped) return;
        try {
          if (options.video.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA) {
            const hits = await detector.detect(options.video);
            const raw = hits[0]?.rawValue?.trim();
            if (raw) options.onDetected(raw);
          }
        } catch {
          // Ignore transient frame decode errors.
        }
        if (!stopped) {
          timerId = window.setTimeout(tick, 140);
        }
      };
      timerId = window.setTimeout(tick, 140);
      return { hasTorch, setTorch, stop };
    }

    // Fallback for iOS Safari / Firefox: lazy-load pure-JS ZXing.
    const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
      import("@zxing/browser"),
      import("@zxing/library"),
    ]);

    if (stopped) {
      stop();
      return { hasTorch, setTorch, stop };
    }

    const hints = new Map();
    hints.set(DecodeHintType.POSSIBLE_FORMATS, [
      BarcodeFormat.EAN_13,
      BarcodeFormat.EAN_8,
      BarcodeFormat.UPC_A,
      BarcodeFormat.UPC_E,
      BarcodeFormat.CODE_128,
      BarcodeFormat.QR_CODE,
    ]);
    hints.set(DecodeHintType.TRY_HARDER, true);

    const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 150 });
    const controls = await reader.decodeFromStream(stream, options.video, (result) => {
      if (stopped || !result) return;
      const text = result.getText()?.trim();
      if (text) options.onDetected(text);
    });
    zxingStop = () => controls.stop();
    return { hasTorch, setTorch, stop };
  } catch (err) {
    stop();
    throw Object.assign(err instanceof Error ? err : new Error("Camera error"), {
      scannerCode: "camera_error" as ScannerErrorCode,
    });
  }
}
