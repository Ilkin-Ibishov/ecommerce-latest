import { useEffect, useState } from "react";

/**
 * True only after `flag` has stayed true for `delayMs`. Design D shows a skeleton only when
 * loading takes longer than 300 ms, so quick loads do not flash a placeholder.
 */
export function useDelayedFlag(flag: boolean, delayMs = 300): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!flag) {
      setShown(false);
      return;
    }
    const id = window.setTimeout(() => setShown(true), delayMs);
    return () => window.clearTimeout(id);
  }, [flag, delayMs]);
  return shown;
}
