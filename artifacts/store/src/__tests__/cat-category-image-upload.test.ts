// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  rows: [] as unknown[],
  adminJson: vi.fn(),
  isAdmin: true,
  compressMock: vi.fn(),
}));

vi.mock("browser-image-compression", () => ({ default: mocks.compressMock }));
vi.mock("@/lib/admin-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/admin-fetch")>()),
  adminJson: mocks.adminJson,
}));
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor(mocks.isAdmin ? "admin" : "staff") }; });
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", async () => {
  const { default: messages } = await import("@/lib/i18n/messages");
  const lookup = (obj: unknown, key: string): string => {
    let cur: unknown = obj;
    for (const part of key.split(".")) {
      if (cur && typeof cur === "object" && part in cur) cur = (cur as Record<string, unknown>)[part];
      else return key;
    }
    return typeof cur === "string" ? cur : key;
  };
  return { useI18n: () => ({ t: (k: string) => lookup(messages.en, k), locale: "en" }) };
});
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: () => ({
      select: () => ({
        order: async () => ({ data: mocks.rows, error: null }),
      }),
    }),
  }),
}));

import AdminCategoriesPage from "@/pages/admin/CategoriesPage";
import { ApiError } from "@/lib/api-client";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.rows = [
    { id: "cat-1", slug: "phones", icon_url: null, parent_id: null, is_active: true, position: 0,
      category_translations: [{ lang_code: "az", title: "Telefonlar" }], product_categories: [{ count: 0 }] },
  ];
  mocks.isAdmin = true;
  mocks.compressMock.mockImplementation(async (f: File) => f);
});
afterEach(() => cleanup());

async function openNewCategoryForm() {
  render(React.createElement(AdminCategoriesPage));
  await screen.findByText("Telefonlar");
  fireEvent.click(screen.getByRole("button", { name: /New Category/ }));
}

describe("Category image upload alongside URL input", () => {
  it("uploads an image file, previews it, and saves the returned URL", async () => {
    const uploadedUrl = "https://cdn.example.com/product-images/store-1/cat.webp";
    mocks.adminJson.mockResolvedValueOnce({ url: uploadedUrl }).mockResolvedValueOnce({ id: "cat-new" });

    await openNewCategoryForm();
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput).toBeTruthy();

    const file = new File([new Uint8Array([1, 2, 3])], "cat.png", { type: "image/png" });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(mocks.adminJson).toHaveBeenCalledWith("/api/admin/upload", expect.objectContaining({ method: "POST" }));
    });
    const urlInput = screen.getByLabelText("Category image (optional)") as HTMLInputElement;
    await waitFor(() => expect(urlInput.value).toBe(uploadedUrl));
    expect((document.querySelector(`img[src="${uploadedUrl}"]`) as HTMLImageElement | null)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Page address/), { target: { value: "audio" } });
    fireEvent.change(screen.getByLabelText("Title (az)"), { target: { value: "Audio" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(mocks.adminJson).toHaveBeenCalledWith("/api/admin/categories", {
        method: "POST",
        body: JSON.stringify({
          slug: "audio",
          icon_url: uploadedUrl,
          parent_id: null,
          translations: [{ lang_code: "az", title: "Audio" }],
          is_active: true,
        }),
      });
    });
  });

  it("supports pasting a link directly and clearing the image", async () => {
    await openNewCategoryForm();
    const urlInput = screen.getByLabelText("Category image (optional)") as HTMLInputElement;
    fireEvent.change(urlInput, { target: { value: "https://example.com/icon.png" } });
    expect(urlInput.value).toBe("https://example.com/icon.png");
    expect(document.querySelector('img[src="https://example.com/icon.png"]')).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Remove image" }));
    expect(urlInput.value).toBe("");
    expect(document.querySelector('img[src="https://example.com/icon.png"]')).toBeNull();
  });

  it("rejects unsupported file types without uploading and maps server errors safely", async () => {
    await openNewCategoryForm();
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const svg = new File(["<svg/>"], "bad.svg", { type: "image/svg+xml" });
    fireEvent.change(fileInput, { target: { files: [svg] } });
    expect((await screen.findByRole("alert")).textContent).toBe("Only JPEG, PNG, WebP, and AVIF images are accepted.");
    expect(mocks.adminJson).not.toHaveBeenCalled();

    mocks.adminJson.mockRejectedValueOnce(new ApiError("raw server internals", 413));
    const png = new File([new Uint8Array([1])], "big.png", { type: "image/png" });
    fireEvent.change(fileInput, { target: { files: [png] } });
    expect((await screen.findByRole("alert")).textContent).toBe("Image must be 10 MB or smaller.");
    expect(screen.queryByText(/raw server internals/)).toBeNull();
  });

  it("disables save while uploading and ignores stale upload if user edits URL", async () => {
    let resolveUpload!: (v: { url: string }) => void;
    mocks.adminJson.mockImplementationOnce(() => new Promise((r) => { resolveUpload = r; }));

    await openNewCategoryForm();
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [new File([new Uint8Array([1])], "a.png", { type: "image/png" })] } });

    await waitFor(() => expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true));
    const urlInput = screen.getByLabelText("Category image (optional)") as HTMLInputElement;
    fireEvent.change(urlInput, { target: { value: "https://manual.example/x.png" } });
    resolveUpload({ url: "https://stale.example/y.png" });

    await waitFor(() => expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(false));
    expect(urlInput.value).toBe("https://manual.example/x.png");
  });

  it("hides the upload button for staff sellers and hides the image field for subcategories", async () => {
    mocks.isAdmin = false;
    await openNewCategoryForm();
    expect(screen.queryByRole("button", { name: "Upload image" })).toBeNull();
    expect(screen.getByLabelText("Category image (optional)")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Add subcategory Telefonlar" }));
    expect(screen.queryByLabelText("Category image (optional)")).toBeNull();
  });
});
