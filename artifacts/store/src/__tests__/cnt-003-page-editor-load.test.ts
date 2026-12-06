// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import PageEditorPage from "@/pages/admin/PageEditorPage";

const mocks = vi.hoisted(() => {
  const editorState = { html: "" };
  const fakeEditor = {
    getHTML: () => editorState.html,
    commands: {
      setContent: vi.fn((content: string) => {
        editorState.html = content;
      }),
    },
    isActive: () => false,
  };
  return {
    adminJsonSpy: vi.fn(),
    navigateSpy: vi.fn(),
    toastSpy: vi.fn(),
    editorState,
    fakeEditor,
  };
});

vi.mock("@tiptap/react", () => ({
  useEditor: () => mocks.fakeEditor,
  EditorContent: () => React.createElement("div", { "data-testid": "tiptap-editor" }),
}));

vi.mock("@/components/admin/page-editor/EditorToolbar", () => ({
  EditorToolbar: () => React.createElement("div", { "data-testid": "editor-toolbar" }),
}));

vi.mock("@/lib/admin-fetch", () => ({ adminJson: mocks.adminJsonSpy }));
vi.mock("@/hooks/use-toast", () => ({ toast: mocks.toastSpy }));

vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) =>
    React.createElement("a", { href }, children),
  useLocation: () => ["/admin/pages/page-draft-1/edit", mocks.navigateSpy],
}));

vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => k, locale: "en" }),
}));

const DRAFT_PAGE = {
  id: "page-draft-1",
  slug: "delivery-terms",
  is_system: false,
  published: false,
  show_in_header: false,
  show_in_footer: true,
  sort_order: 1,
  page_translations: [
    {
      id: "tr-az",
      locale: "az",
      title: "Çatdırılma şərtləri",
      content: "<p>Bakı daxili pulsuz çatdırılma</p>",
      meta_title: "Çatdırılma",
      meta_description: "Şərtlər",
    },
    {
      id: "tr-ru",
      locale: "ru",
      title: "Условия доставки",
      content: "<p>Бесплатная доставка по Баку</p>",
      meta_title: "Доставка",
      meta_description: "Условия",
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.editorState.html = "";
});

afterEach(() => {
  cleanup();
});

describe("CNT-003: PageEditorPage draft loading and load-failure guard", () => {
  it("loads an unpublished draft with full content in a single GET /admin/pages/:id request", async () => {
    mocks.adminJsonSpy.mockResolvedValueOnce(DRAFT_PAGE);

    const { container } = render(React.createElement(PageEditorPage, { pageId: "page-draft-1" }));

    await waitFor(() => {
      const titleInput = container.querySelector('input[name="title"]') as HTMLInputElement | null;
      expect(titleInput?.value).toBe("Çatdırılma şərtləri");
    });

    // Exactly ONE request — never /admin/pages list or public /pages/:slug
    expect(mocks.adminJsonSpy).toHaveBeenCalledTimes(1);
    expect(String(mocks.adminJsonSpy.mock.calls[0][0])).toMatch(/\/admin\/pages\/page-draft-1$/);

    // Editor hydrated with the draft's AZ content and SEO fields
    expect(mocks.fakeEditor.commands.setContent).toHaveBeenCalledWith("<p>Bakı daxili pulsuz çatdırılma</p>");
    expect((container.querySelector('input[name="meta_title"]') as HTMLInputElement).value).toBe("Çatdırılma");

    // Switching to RU loads the draft's RU content
    fireEvent.click(screen.getByRole("tab", { name: "Русский" }));
    expect((container.querySelector('input[name="title"]') as HTMLInputElement).value).toBe("Условия доставки");
    expect(mocks.fakeEditor.commands.setContent).toHaveBeenLastCalledWith("<p>Бесплатная доставка по Баку</p>");
  });

  it("shows an error and blocks Save when loading the page fails", async () => {
    mocks.adminJsonSpy.mockRejectedValueOnce(new Error("Server error"));

    render(React.createElement(PageEditorPage, { pageId: "page-draft-1" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Server error");
    expect(screen.queryByRole("button", { name: "Admin.Common.save" })).toBeNull();
  });

  it("saving an unchanged draft leaves translations untouched (does not overwrite with empty content)", async () => {
    mocks.adminJsonSpy.mockResolvedValueOnce(DRAFT_PAGE);
    mocks.adminJsonSpy.mockResolvedValueOnce(DRAFT_PAGE); // PATCH metadata

    const { container } = render(React.createElement(PageEditorPage, { pageId: "page-draft-1" }));

    await waitFor(() => {
      expect((container.querySelector('input[name="title"]') as HTMLInputElement | null)?.value).toBe(
        "Çatdırılma şərtləri",
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Admin.Common.save" }));

    await waitFor(() => {
      expect(mocks.adminJsonSpy).toHaveBeenCalledTimes(2);
    });

    // Only PATCH /admin/pages/:id ran; zero PUT translation overwrites
    const [patchUrl, patchOpts] = mocks.adminJsonSpy.mock.calls[1] as [string, RequestInit];
    expect(String(patchUrl)).toMatch(/\/admin\/pages\/page-draft-1$/);
    expect(patchOpts.method).toBe("PATCH");
  });
});
