import type { PageSettings } from "../lib/model";

export type PageHtmlInput = {
  root: HTMLElement;
  page: PageSettings;
  pages: number;
  blockPages: number[];
  title: string;
};

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const footerText = (page: PageSettings, index: number, pages: number) => {
  const mode = page.footerMode ?? "both";
  if (mode === "none") return "";
  const template = mode === "page" ? "{page}" : page.footer || "第 {page} 页 / 共 {pages} 页";
  return template.replace(/\{page\}/g, String(index + 1)).replace(/\{pages\}/g, String(pages));
};

const footerAlign = (page: PageSettings) =>
  page.pageNumberAlign === "left" ? "left" : page.pageNumberAlign === "right" ? "right" : "center";

const documentCss = `
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { background: #eef1f6; color: #222733; font-family: "Songti SC", "STSong", "Source Han Serif SC", "Noto Serif CJK SC", "SimSun", serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.page { position: relative; width: var(--page-w); height: var(--page-h); margin: 0 auto 22px; background: #fff; overflow: hidden; break-after: page; page-break-after: always; }
.page:last-child { break-after: auto; page-break-after: auto; }
.page-header, .page-footer { position: absolute; left: var(--ml); right: var(--mr); height: 5mm; display: flex; align-items: center; color: #8f97a8; font-family: "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; font-size: 8pt; letter-spacing: .05em; }
.page-header { top: var(--header-top); justify-content: space-between; border-bottom: .35pt solid #e3e7f0; }
.page-footer { top: var(--footer-top); justify-content: var(--footer-justify); border-top: .35pt solid #e3e7f0; }
.page-content { height: 100%; padding: var(--mt) var(--mr) var(--mb) var(--ml); overflow: hidden; }
.penna-prose { color: #222733; font-size: 12pt; line-height: 1.78; word-break: break-word; }
.penna-prose > * { margin-top: 0; }
.penna-prose p { margin: 0 0 .55em; min-height: 1.78em; }
.penna-prose h1 { font-size: 26pt; line-height: 1.3; margin: .55em 0 .35em; font-weight: 700; }
.penna-prose h2 { font-size: 20pt; line-height: 1.35; margin: .55em 0 .3em; font-weight: 700; }
.penna-prose h3 { font-size: 16pt; line-height: 1.4; margin: .5em 0 .25em; font-weight: 700; }
.penna-prose h4 { font-size: 14pt; line-height: 1.4; margin: .5em 0 .2em; font-weight: 700; }
.penna-prose h5 { font-size: 12.5pt; line-height: 1.45; margin: .45em 0 .2em; font-weight: 700; }
.penna-prose h6 { font-size: 11pt; line-height: 1.45; margin: .45em 0 .2em; font-weight: 700; }
.penna-prose ul, .penna-prose ol { margin: .25em 0 .6em; padding-left: 1.5em; }
.penna-prose li { margin: .12em 0; }
.penna-prose blockquote { margin: .5em 0; padding: .2em 0 .2em 1em; border-left: 2pt solid #cbd2e0; color: #5c6578; }
.penna-prose pre { margin: .5em 0; padding: .6em .8em; background: #f5f7fb; border: .35pt solid #e3e7f0; white-space: pre-wrap; font-family: "Cascadia Code", Consolas, monospace; font-size: 9.5pt; line-height: 1.6; }
.penna-prose code { padding: 0 .15em; background: #f5f7fb; font-family: "Cascadia Code", Consolas, monospace; font-size: .92em; }
.penna-prose hr { border: 0; border-top: .6pt solid #d5dbe9; margin: 1em 0; }
.penna-prose a { color: #3b5bdb; text-decoration: underline; }
.penna-prose img { max-width: 100%; height: auto; display: block; margin: .5em 0; }
.penna-prose img[data-align="left"] { margin-left: 0; margin-right: auto; }
.penna-prose img[data-align="center"] { margin-left: auto; margin-right: auto; }
.penna-prose img[data-align="right"] { margin-left: auto; margin-right: 0; }
.penna-prose table { width: 100%; border-collapse: collapse; margin: .6em 0; table-layout: fixed; }
.penna-prose th, .penna-prose td { border: .5pt solid #c8cfdd; padding: .25em .4em; vertical-align: top; font-size: 10.5pt; }
.penna-prose th { background: #f2f5fa; font-weight: 700; }
.penna-prose .selectedCell:after { display: none; }
.penna-prose .tableWrapper { overflow: visible; }
.penna-prose .doc-toc { margin: 4pt 0 16pt; padding: 8pt 10pt; border-left: 2pt solid #0e9f6e; background: #f3faf7; }
.penna-prose .doc-toc-title { font-family: "Segoe UI", "PingFang SC", sans-serif; font-size: 9pt; font-weight: 700; letter-spacing: .16em; color: #14532d; margin-bottom: 5pt; }
.penna-prose .doc-toc-row { display: flex; gap: 8pt; padding: 2pt 0; border-bottom: .3pt dotted #d8e4de; font-size: 9pt; }
.penna-prose .doc-toc-text { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.penna-prose .doc-toc-page { color: #7a8394; }
.penna-prose .doc-toc-row.level-2 { padding-left: 8pt; }
.penna-prose .doc-toc-row.level-3, .penna-prose .doc-toc-row.level-4, .penna-prose .doc-toc-row.level-5, .penna-prose .doc-toc-row.level-6 { padding-left: 16pt; }
.penna-prose .doc-footnote-ref { vertical-align: super; font-size: .64em; font-weight: 700; color: #2f6fdd; line-height: 0; }
.penna-prose .doc-footnote-list { margin-top: 18pt; padding-top: 6pt; border-top: .5pt solid #d5dbe9; color: #5c6578; font-size: 9pt; line-height: 1.65; }
.penna-prose .doc-footnote-title { margin-bottom: 3pt; color: #222733; font-size: 9.5pt; font-weight: 700; letter-spacing: .08em; }
.penna-prose .doc-footnote-item { display: flex; gap: 5pt; margin: 0 0 2pt; }
.penna-prose .doc-footnote-num { flex: 0 0 auto; color: #2f6fdd; font-weight: 700; }
.penna-prose .doc-footnote-text { flex: 1; }
.penna-prose .doc-caption { display: flex; gap: 6pt; justify-content: center; margin: 4pt 0 10pt; color: #5c6578; font-size: 9.5pt; text-align: center; text-indent: 0; }
.penna-prose .doc-caption-prefix { font-weight: 700; color: #222733; }
.penna-prose .doc-cross-ref { color: #2f6fdd; }
@page { size: var(--page-size); margin: 0; }
@media screen { body { padding: 24px 0 40px; } .page { box-shadow: 0 1px 2px rgba(31,36,48,.06), 0 14px 34px rgba(31,36,48,.10); } }
@media print { body { background: #fff; padding: 0; } .page { margin: 0; box-shadow: none; } }
`;

export function buildPageHtml({ root, page, pages, blockPages, title }: PageHtmlInput): string {
  const blocks = Array.from(root.children).filter((element) => {
    if (!(element instanceof HTMLElement)) return false;
    if (element.classList.contains("page-gap")) return false;
    return element.tagName !== "BR";
  }) as HTMLElement[];
  const pageOf = (index: number) => Math.min(Math.max(1, blockPages[index] ?? pages), Math.max(1, pages));
  const groups: { nodes: string[] }[] = Array.from({ length: Math.max(1, pages) }, () => ({ nodes: [] }));
  blocks.forEach((block, index) => {
    const clone = block.cloneNode(true) as HTMLElement;
    clone.querySelectorAll(".page-gap").forEach((gap) => gap.remove());
    clone.querySelectorAll(".column-resize-handle").forEach((handle) => handle.remove());
    clone.querySelectorAll(".resize-cursor").forEach((node) => node.classList.remove("resize-cursor"));
    clone.querySelectorAll("[contenteditable]").forEach((node) => node.removeAttribute("contenteditable"));
    clone.querySelectorAll(".ProseMirror-selectednode, .selectedCell, .is-editor-empty").forEach((node) => {
      node.classList.remove("ProseMirror-selectednode", "selectedCell", "is-editor-empty");
    });
    clone.querySelectorAll("span.doc-comment").forEach((span) => {
      const text = Array.from(span.childNodes);
      span.replaceWith(...text);
    });
    clone.classList.remove("ProseMirror-selectednode");
    groups[pageOf(index) - 1].nodes.push(clone.outerHTML);
  });

  const pageMarkup = groups
    .map((group, index) => {
      const header = escapeHtml(page.header || title || " ");
      const footer = escapeHtml(footerText(page, index, groups.length));
      return `<section class="page">
  <div class="page-header"><span>${header}</span><span>PENNA</span></div>
  <div class="page-content"><div class="penna-prose">${group.nodes.join("\n")}</div></div>
  ${page.showPageNumber === false || footer === "" ? "" : `<div class="page-footer"><span>${footer}</span></div>`}
</section>`;
    })
    .join("\n");

  const headerTop = Math.max(4, page.marginTopMm - 7).toFixed(2);
  const footerTop = (page.heightMm - Math.max(6, page.marginBottomMm - 3)).toFixed(2);

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title || "Penna 文档")}</title>
<style>:root { --page-w: ${page.widthMm}mm; --page-h: ${page.heightMm}mm; --page-size: ${page.widthMm}mm ${page.heightMm}mm; --mt: ${page.marginTopMm}mm; --mb: ${page.marginBottomMm}mm; --ml: ${page.marginLeftMm}mm; --mr: ${page.marginRightMm}mm; --header-top: ${headerTop}mm; --footer-top: ${footerTop}mm; --footer-justify: ${footerAlign(page)}; }
${documentCss}</style>
</head>
<body>
${pageMarkup}
</body>
</html>`;
}
