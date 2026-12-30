import { useEffect, useMemo, useRef, useState } from "react";
import type { CounterCatalog, CounterFavorite } from "@workspace/api-client-react";
import { listRows, menuEntries, type MenuEntry } from "./catalog-lists";

/**
 * Which list of the till's left menu is open (TILL-1). One at a time, none when the page opens. A choice of a product,
 * the X, Esc, the same entry again, typing or a scan close it. An entry that disappears closes its list too.
 */
export function useCatalogMenu({ catalog, favorites, onOpen, onPick, onClosed }: {
  catalog: CounterCatalog | null;
  favorites: CounterFavorite[] | null;
  /** A list was opened: the page reloads the catalogue, so the rows are fresh. */
  onOpen: () => void;
  /** A product was chosen in a list: the page asks the lookup, as a scan would. */
  onPick: (productId: string) => void;
  /** After the menu or the list was used: the page gives the focus back to the scan box. */
  onClosed: () => void;
}) {
  const entries = useMemo(() => menuEntries(catalog, favorites), [catalog, favorites]);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const open: MenuEntry | null = entries.find((e) => e.key === openKey) ?? null;
  useEffect(() => {
    if (openKey && !open) setOpenKey(null);
  }, [openKey, open]);
  const rows = useMemo(() => (open ? listRows(open, catalog, favorites) : []), [open, catalog, favorites]);

  const close = () => {
    setOpenKey(null);
    onClosed();
  };
  const choose = (entry: MenuEntry) => {
    if (entry.key === openKey) {
      close();
      return;
    }
    setOpenKey(entry.key);
    onOpen();
    onClosed();
  };
  const pick = (productId: string) => {
    setOpenKey(null);
    onPick(productId);
  };
  // Typing or a scan closes the list and leaves the focus where it is.
  const dismiss = () => setOpenKey(null);

  const closeRef = useRef(close);
  closeRef.current = close;
  // Esc closes the list, also from the search box (which clears its text on Esc too), unless a dialog takes the key.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.activeElement?.closest('dialog, [role="dialog"], [role="alertdialog"]')) return;
      closeRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return { entries, open, rows, choose, close, pick, dismiss };
}
