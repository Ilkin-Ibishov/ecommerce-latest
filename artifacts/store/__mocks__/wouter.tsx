import type { AnchorHTMLAttributes, ReactNode } from "react";
import { vi } from "vitest";

/**
 * Used by `vi.mock("wouter")` with no factory in store-unit tests: Link renders a plain <a> with its
 * props, useLocation sits on "/". Tests that assert a path or a navigate spy keep their own factory.
 */
export const Link = ({ href, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children?: ReactNode }) => (
  <a href={href} {...rest}>{children}</a>
);

export const useLocation = () => ["/", vi.fn()] as const;
