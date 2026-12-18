import type { ReactNode } from "react";

/**
 * Used by `vi.mock("@/lib/i18n/context")` with no factory: t() echoes the key, so tests query
 * stable strings like "Admin.Common.delete". Tests that need real English or a custom t() keep
 * their own factory.
 */
export const useI18n = () => ({ t: (k: string) => k, locale: "en" });

export const I18nProvider = ({ children }: { children: ReactNode }) => children;
