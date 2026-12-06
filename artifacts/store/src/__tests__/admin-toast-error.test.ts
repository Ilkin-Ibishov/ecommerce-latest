// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { AdminApiError } from "@/lib/admin-fetch";
import { toastAdminError, toastAdminSuccess, useToast } from "@/hooks/use-toast";
import { renderHook, act } from "@testing-library/react";

const t = (key: string) => key;

describe("SHL-004: shared admin toast helpers", () => {
  beforeEach(() => {
    const { result } = renderHook(() => useToast());
    act(() => {
      result.current.dismiss();
    });
  });

  it("maps 401 AdminApiError to Admin.Counter.sessionExpired", () => {
    const { result } = renderHook(() => useToast());
    act(() => {
      toastAdminError(t, new AdminApiError("Unauthorized", 401));
    });

    const latest = result.current.toasts[0];
    expect(latest.variant).toBe("destructive");
    expect(latest.title).toBe("Admin.Common.error");
    expect(latest.description).toBe("Admin.Counter.sessionExpired");
  });

  it("maps TypeError (fetch failure) to Admin.Common.networkError", () => {
    const { result } = renderHook(() => useToast());
    act(() => {
      toastAdminError(t, new TypeError("Failed to fetch"));
    });

    const latest = result.current.toasts[0];
    expect(latest.variant).toBe("destructive");
    expect(latest.description).toBe("Admin.Common.networkError");
  });

  it("uses API Error message for 4xx/5xx AdminApiError and falls back on SyntaxError", () => {
    const { result } = renderHook(() => useToast());

    act(() => {
      toastAdminError(t, new AdminApiError("Store is suspended", 403));
    });
    expect(result.current.toasts[0].description).toBe("Store is suspended");

    act(() => {
      toastAdminError(t, new SyntaxError("Unexpected token < in JSON"), "Admin.Common.error");
    });
    expect(result.current.toasts[0].description).toBe("Admin.Common.error");
  });

  it("toastAdminSuccess creates a success variant toast", () => {
    const { result } = renderHook(() => useToast());
    act(() => {
      toastAdminSuccess("Saved", "Success");
    });

    const latest = result.current.toasts[0];
    expect(latest.variant).toBe("success");
    expect(latest.title).toBe("Success");
    expect(latest.description).toBe("Saved");
  });
});
