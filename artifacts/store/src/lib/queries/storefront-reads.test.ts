import { describe, expect, it, vi } from "vitest";
import { selectProductBySlug } from "./storefront-reads";

describe("selectProductBySlug", () => {
  it("uses .maybeSingle() and resolves { data: null, error: null } for a non-existent slug", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const single = vi.fn();
    const eqStatus = vi.fn().mockReturnValue({ maybeSingle, single });
    const eqSlug = vi.fn().mockReturnValue({ eq: eqStatus });
    const select = vi.fn().mockReturnValue({ eq: eqSlug });
    const from = vi.fn().mockReturnValue({ select });
    const supabase = { from } as unknown as Parameters<typeof selectProductBySlug>[0];

    const result = await selectProductBySlug(supabase, "does-not-exist");

    expect(from).toHaveBeenCalledWith("products");
    expect(eqSlug).toHaveBeenCalledWith("slug", "does-not-exist");
    expect(eqStatus).toHaveBeenCalledWith("status", "active");
    expect(maybeSingle).toHaveBeenCalledTimes(1);
    expect(single).not.toHaveBeenCalled();
    expect(result).toEqual({ data: null, error: null });
  });
});
