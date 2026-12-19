// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { isAllowedCmsUrl, sanitizeCmsHtml } from "@/lib/sanitize-cms-html";

// TR-1 FR-1.3 / AC-1.3 / AC-1.4: info page HTML is cleaned in the browser before it is shown.
describe("sanitizeCmsHtml", () => {
  it("drops event handler attributes such as onerror", () => {
    const out = sanitizeCmsHtml('<p>Hi</p><img src="x" onerror="alert(1)">');
    const box = document.createElement("div");
    box.innerHTML = out;
    const img = box.querySelector("img");
    expect(img).not.toBeNull();
    expect(img!.hasAttribute("onerror")).toBe(false);
    expect(out).not.toContain("onerror");
  });

  it("drops script, style and iframe elements", () => {
    const out = sanitizeCmsHtml('<p>a</p><script>alert(1)</script><style>p{}</style><iframe src="https://x.example"></iframe>');
    expect(out).toBe("<p>a</p>");
  });

  it("drops javascript: links but keeps the link text", () => {
    const out = sanitizeCmsHtml('<p><a href="javascript:alert(1)">click</a></p>');
    expect(out).not.toContain("javascript:");
    expect(out).toContain("click");
  });

  it("drops attributes outside the allowed list", () => {
    const out = sanitizeCmsHtml('<p style="color:red" class="x" id="y" data-x="1" aria-label="z"><a href="/az/page/x" target="_blank">x</a></p>');
    expect(out).toBe('<p><a href="/az/page/x">x</a></p>');
  });

  it("keeps the allowed tags and attributes unchanged", () => {
    const html =
      "<h2>Title</h2><h3>Sub</h3><h4>Small</h4><p><strong>b</strong> <em>i</em><br></p>" +
      '<ul><li>one</li></ul><ol><li>two</li></ol><blockquote>q</blockquote>' +
      '<p><a href="https://example.com/x">link</a> <a href="mailto:a@example.com">mail</a> <a href="tel:+994501112233">tel</a></p>' +
      '<p><img src="https://cdn.example.com/a.png" alt="A"></p>';
    expect(sanitizeCmsHtml(html)).toBe(html);
  });

  it("drops data: image sources, as the API does", () => {
    expect(sanitizeCmsHtml('<p><img src="data:image/svg+xml;base64,PHN2Zy8+" alt="x"></p>')).toBe('<p><img alt="x"></p>');
  });

  it("keeps an attribute only on the tag that allows it", () => {
    expect(sanitizeCmsHtml('<p><a href="/x" src="https://t.example/p" alt="y">l</a></p>')).toBe('<p><a href="/x">l</a></p>');
    expect(sanitizeCmsHtml('<p><img src="/a.png" href="https://e.example" alt="a"></p>')).toBe('<p><img src="/a.png" alt="a"></p>');
  });

  it("allows relative links and the listed schemes only", () => {
    for (const ok of ["/az/page/x", "page/x", "#top", "https://e.example", "mailto:a@e.example", "tel:+994", "ftp://e.example/f"]) {
      expect(isAllowedCmsUrl(ok)).toBe(true);
    }
    for (const bad of ["javascript:alert(1)", " java\tscript:alert(1)", "data:text/html,x", "vbscript:x", "JAVASCRIPT:x"]) {
      expect(isAllowedCmsUrl(bad)).toBe(false);
    }
  });

  it("unwraps tags outside the allowed list and keeps their text", () => {
    expect(sanitizeCmsHtml("<div><span>text</span></div>")).toBe("text");
  });
});

describe("CmsPage", () => {
  it("passes page content through sanitizeCmsHtml before rendering it", () => {
    const src = fs.readFileSync(path.resolve(import.meta.dirname, "../pages/storefront/CmsPage.tsx"), "utf8");
    expect(src).toContain("dangerouslySetInnerHTML={{ __html: sanitizeCmsHtml(page!.translation.content) }}");
    expect(src.match(/dangerouslySetInnerHTML/g)).toHaveLength(1);
  });
});
