import { useEffect, useRef, useState } from "react";

const PHONE_QUERY = "(max-width: 767px)";

function matchesPhone(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(PHONE_QUERY).matches
    : false;
}

/**
 * The phone menu ("More" sheet). On phones the menu is a modal sheet: the closed sheet is inert
 * (out of the tab order and the accessibility tree), the page behind an open sheet is inert,
 * focus moves to the close button on open and back to the "More" button on close, Escape and a
 * route change close it. On tablets and desktops the same element is the always-visible sidebar.
 */
export function useMobileDrawer(location: string) {
  const [open, setOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(matchesPhone);
  const sidebarRef = useRef<HTMLElement>(null);
  const mainContainerRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);

  // Close on route change (a menu link was followed)
  useEffect(() => {
    setOpen(false);
  }, [location]);

  // Track the phone breakpoint so the closed sheet is inert on phones only
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia(PHONE_QUERY);
    const update = () => setIsMobile(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);

  // Keep the closed sheet out of tab order & AT tree; trap focus inside when open
  useEffect(() => {
    if (sidebarRef.current) sidebarRef.current.inert = isMobile && !open;
    if (mainContainerRef.current) mainContainerRef.current.inert = isMobile && open;
  }, [isMobile, open]);

  // Move focus into the sheet on open and return it to the "More" button on close
  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      closeButtonRef.current?.focus();
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      menuButtonRef.current?.focus();
    }
  }, [open]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return { open, setOpen, isMobile, sidebarRef, mainContainerRef, menuButtonRef, closeButtonRef };
}
