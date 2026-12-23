import { createContext } from "react";

/**
 * Exposes whether the desktop/tablet admin sidebar is currently hidden (#616),
 * so pages like the till can restore focus to their barcode input after toggling.
 */
export const AdminMenuContext = createContext<{ menuHidden: boolean }>({ menuHidden: false });
