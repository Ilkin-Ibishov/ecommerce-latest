// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import { ProductImagePanel } from "@/components/admin/ProductImagePanel";
import { ImageGrid } from "@/components/admin/ImageGrid";
import { ImagePasteTab } from "@/components/admin/ImagePasteTab";
import { ImageUploadTab } from "@/components/admin/ImageUploadTab";
import { ImageBarcodeTab } from "@/components/admin/ImageBarcodeTab";
import { ImageSearchTab } from "@/components/admin/ImageSearchTab";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
  rawFetchSpy: vi.fn(),
}));

vi.mock("@/lib/admin-fetch", () => ({
  adminFetch: mocks.adminFetchSpy,
}));

vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => k, locale: "en" }),
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", mocks.rawFetchSpy);
  vi.stubGlobal("URL", {
    ...URL,
    createObjectURL: vi.fn(() => "blob:mock-preview"),
    revokeObjectURL: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CAT-001: Product image panel components authenticate via adminFetch", () => {
  it("ProductImagePanel loads images via adminFetch and never calls raw fetch", async () => {
    mocks.adminFetchSpy.mockResolvedValueOnce(
      jsonResponse({
        images: [
          { id: "img-1", url: "https://cdn.example.com/a.jpg", sort_order: 0, source: "paste" },
        ],
      }),
    );

    render(React.createElement(ProductImagePanel, { productId: "prod-1" }));

    await waitFor(() => {
      expect(screen.getByText("1/5 images")).toBeTruthy();
    });
    expect(mocks.adminFetchSpy).toHaveBeenCalledTimes(1);
    expect(String(mocks.adminFetchSpy.mock.calls[0][0])).toContain("/admin/products/prod-1/images");
    expect(mocks.rawFetchSpy).not.toHaveBeenCalled();
  });

  it("ProductImagePanel shows an error alert and does not fall back to empty grid on failure", async () => {
    mocks.adminFetchSpy.mockResolvedValueOnce(jsonResponse({ error: "Forbidden" }, 403));

    render(React.createElement(ProductImagePanel, { productId: "prod-1" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Forbidden");
    expect(screen.queryByText(/No images yet/i)).toBeNull();
    expect(mocks.rawFetchSpy).not.toHaveBeenCalled();
  });

  it("ImageGrid deletes via adminFetch and displays error when delete fails", async () => {
    mocks.adminFetchSpy.mockResolvedValueOnce(jsonResponse({ error: "Delete rejected" }, 500));
    const onDelete = vi.fn();

    render(
      React.createElement(ImageGrid, {
        productId: "prod-1",
        images: [{ id: "img-1", url: "https://cdn.example.com/a.jpg", sort_order: 0, source: "upload" }],
        onReorder: vi.fn(),
        onDelete,
      }),
    );

    fireEvent.click(screen.getByLabelText("Delete image"));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Delete rejected");
    expect(onDelete).not.toHaveBeenCalled();
    expect(mocks.adminFetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("/admin/products/prod-1/images/img-1"),
      expect.objectContaining({ method: "DELETE" }),
    );
    expect(mocks.rawFetchSpy).not.toHaveBeenCalled();
  });

  it("ImagePasteTab posts via adminFetch with source=paste", async () => {
    mocks.adminFetchSpy.mockResolvedValueOnce(jsonResponse({ id: "img-2" }, 201));
    const onImageAdded = vi.fn();

    render(
      React.createElement(ImagePasteTab, {
        productId: "prod-1",
        existingUrls: [],
        remainingSlots: 5,
        onImageAdded,
      }),
    );

    const input = screen.getByPlaceholderText(/Paste image URL/i);
    fireEvent.change(input, { target: { value: "https://cdn.example.com/new.jpg" } });
    fireEvent.click(screen.getByRole("button", { name: "Add Image" }));

    await waitFor(() => {
      expect(onImageAdded).toHaveBeenCalledTimes(1);
    });
    expect(mocks.adminFetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("/admin/products/prod-1/images"),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ url: "https://cdn.example.com/new.jpg", source: "paste" }),
      }),
    );
    expect(mocks.rawFetchSpy).not.toHaveBeenCalled();
  });

  it("ImageUploadTab uploads FormData via adminFetch", async () => {
    mocks.adminFetchSpy.mockResolvedValueOnce(jsonResponse({ id: "img-3" }, 201));
    const onImageAdded = vi.fn();

    const { container } = render(
      React.createElement(ImageUploadTab, {
        productId: "prod-1",
        remainingSlots: 5,
        onImageAdded,
      }),
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "photo.png", { type: "image/png" });
    fireEvent.change(fileInput, { target: { files: [file] } });

    const uploadBtn = await screen.findByRole("button", { name: /Upload/i });
    fireEvent.click(uploadBtn);

    await waitFor(() => {
      expect(onImageAdded).toHaveBeenCalledTimes(1);
    });
    expect(mocks.adminFetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("/admin/products/prod-1/images/upload"),
      expect.objectContaining({ method: "POST" }),
    );
    expect(mocks.adminFetchSpy.mock.calls[0][1].body).toBeInstanceOf(FormData);
    expect(mocks.rawFetchSpy).not.toHaveBeenCalled();
  });

  it("ImageBarcodeTab posts barcode lookup via adminFetch", async () => {
    mocks.adminFetchSpy.mockResolvedValueOnce(
      jsonResponse({ images: ["https://cdn.example.com/bc.jpg"] }, 200),
    );

    render(
      React.createElement(ImageBarcodeTab, {
        productId: "prod-1",
        existingUrls: [],
        remainingSlots: 5,
        onImagesSelected: vi.fn(),
      }),
    );

    const input = screen.getByPlaceholderText(/Enter EAN\/UPC barcode/i);
    fireEvent.change(input, { target: { value: "4006381333931" } });
    fireEvent.submit(input.closest("form") as HTMLFormElement);

    await waitFor(() => {
      expect(mocks.adminFetchSpy).toHaveBeenCalledWith(
        expect.stringContaining("/admin/products/prod-1/images/barcode"),
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ barcode: "4006381333931" }),
        }),
      );
    });
    expect(mocks.rawFetchSpy).not.toHaveBeenCalled();
  });

  it("ImageSearchTab ignores Enter during IME composition", async () => {
    render(
      React.createElement(ImageSearchTab, {
        productId: "prod-1",
        existingUrls: [],
        remainingSlots: 5,
        onImagesSelected: vi.fn(),
      }),
    );

    const input = screen.getByPlaceholderText(/Search for product images/i);
    fireEvent.change(input, { target: { value: "iphone" } });
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });

    expect(mocks.adminFetchSpy).not.toHaveBeenCalled();
  });
});
