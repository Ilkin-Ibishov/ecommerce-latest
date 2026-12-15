import { useNavPages, type RawNavPage } from "@/lib/queries/useNavPages";

export type NavPage = RawNavPage;

/** Published pages marked "show in header", in order, shared with the footer query. */
export function useHeaderPages(locale: string): NavPage[] {
  return useNavPages(locale).headerPages;
}
