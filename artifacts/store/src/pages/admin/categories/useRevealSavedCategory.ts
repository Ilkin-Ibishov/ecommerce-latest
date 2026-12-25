import { useEffect, useRef, type MutableRefObject } from "react";
import type { CategoryNode } from "./category-tree";

/**
 * #489: the list page of the main category that holds `id` (itself, or its parent for a subcategory), counted from 1;
 * null when the tree does not have it.
 */
export function pageOfCategory(roots: CategoryNode[], id: string, pageSize: number): number | null {
  const index = roots.findIndex((root) => holds(root, id));
  return index < 0 ? null : Math.floor(index / pageSize) + 1;
}

function holds(root: CategoryNode, id: string): boolean {
  return root.id === id || root.subcategories.some((sub) => sub.id === id);
}

interface Options {
  /** The whole tree as last loaded, not only this page. */
  roots: MutableRefObject<CategoryNode[]>;
  /** The rows on screen; a new array means a load has finished. */
  rows: CategoryNode[];
  search: string;
  clearSearch: () => void;
  page: number;
  setPage: (page: number) => void;
  pageSize: number;
}

/**
 * #489: a saved category shows in the list at once. A new main category goes last, so with more main categories than
 * fit one page it is on a later page, and an active search can hide it. When the saved category is not on screen after
 * the save, the hook clears the search and opens the page that holds it, then lets the list move freely again.
 */
export function useRevealSavedCategory({ roots, rows, search, clearSearch, page, setPage, pageSize }: Options) {
  const target = useRef<string | null>(null);

  useEffect(() => {
    const id = target.current;
    if (!id) return;
    if (rows.some((root) => holds(root, id))) {
      target.current = null;
      return;
    }
    if (search) {
      clearSearch();
      return;
    }
    const wanted = pageOfCategory(roots.current, id, pageSize);
    if (wanted !== null && wanted !== page) {
      setPage(wanted);
      return;
    }
    target.current = null;
    // Runs once per finished load (a new rows array) and reads the latest search and page.
  }, [rows]);

  return (id: string) => {
    target.current = id;
  };
}
