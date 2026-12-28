// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { ApiError } from "@/lib/api-client";

const mocks = vi.hoisted(() => ({ adminJson: vi.fn(), compressMock: vi.fn() }));

vi.mock("browser-image-compression", () => ({ default: mocks.compressMock }));
vi.mock("@/lib/admin-fetch", () => ({ adminJson: mocks.adminJson }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", async () => {
  const { default: messages } = await import("@/lib/i18n/messages");
  const lookup = (key: string): string => {
    let cur: unknown = messages.en;
    for (const part of key.split(".")) {
      if (cur && typeof cur === "object" && part in cur) cur = (cur as Record<string, unknown>)[part];
      else return key;
    }
    return typeof cur === "string" ? cur : key;
  };
  return { useI18n: () => ({ t: lookup, locale: "en" }) };
});

import { BannerImageField } from "@/pages/admin/banners/BannerImageField";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("BannerImageField upload errors", () => {
  it("shows the translated 10 MB message on 413 instead of raw server text", async () => {
    mocks.compressMock.mockImplementation(async (file: File) => file);
    mocks.adminJson.mockRejectedValueOnce(new ApiError("File exceeds the maximum allowed size of 10 MB", 413));
    const onError = vi.fn();
    const { container } = render(
      <BannerImageField imageUrl="" onImageUrlChange={vi.fn()} onError={onError} />,
    );
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [new File([new Uint8Array([1])], "big.png", { type: "image/png" })] } });

    await waitFor(() => expect(onError).toHaveBeenCalledWith("Image must be 10 MB or smaller."));
    expect(onError).not.toHaveBeenCalledWith(expect.stringContaining("exceeds the maximum"));
  });
});
