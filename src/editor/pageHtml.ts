import type { PageSettings } from "../lib/model";
import { pageColumnCount, pageColumnGapMm, pageColumnWidthMm } from "../lib/model";

export type PageHtmlInput = {
  root: HTMLElement;
  page: PageSettings;
  pages: number;
  blockPages: number[];
  title: string;
  /** 量版模式：全部内容塞进一个不限高的页面，用来在导出前量真实高度（导出分页要用它，不能用编辑器的近似值）。 */
  measure?: boolean;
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
.page-header, .page-footer { position: absolute; left: var(--ml); right: var(--mr); height: 5mm; display: flex; align-items: center; color: #8f97a8; font-family: "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; font-size: 8pt; }
.page-header { top: var(--header-top); justify-content: space-between; gap: 6mm; }
/* 页眉正文不许折行：原稿 Word 里就是一行，折了说明我们给的宽度比 Word 窄 */
.page-header > span:first-child { flex: 1 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: clip; }
.page-header > span:last-child { flex: 0 0 auto; letter-spacing: .05em; }
.page-footer { top: var(--footer-top); justify-content: var(--footer-justify); }
.page-content { position: absolute; top: var(--ct, var(--mt)); left: var(--ml); width: calc(var(--page-w) - var(--ml) - var(--mr)); height: calc(var(--page-h) - var(--ct, var(--mt)) - var(--mb)); overflow: hidden; }
.penna-prose { color: #222733; font-size: 10.5pt; line-height: 1.78; word-break: break-word; white-space: break-spaces; }
.penna-prose > * { margin-top: 0; }
/* 必须与编辑器 theme.css 完全一致，否则导出 PDF 的行距比屏上大一截，页数/分页都对不上 */
.penna-prose p { margin: 0 0 10px; }
.penna-prose h1 { font-size: 26pt; line-height: 1.3; margin: .55em 0 .35em; font-weight: 700; }
.penna-prose h2 { font-size: 20pt; line-height: 1.35; margin: .55em 0 .3em; font-weight: 700; }
.penna-prose h3 { font-size: 16pt; line-height: 1.4; margin: .5em 0 .25em; font-weight: 700; }
.penna-prose h4 { font-size: 14pt; line-height: 1.4; margin: .5em 0 .2em; font-weight: 700; }
.penna-prose h5 { font-size: 12.5pt; line-height: 1.45; margin: .45em 0 .2em; font-weight: 700; }
.penna-prose h6 { font-size: 11pt; line-height: 1.45; margin: .45em 0 .2em; font-weight: 700; }
.penna-prose ul, .penna-prose ol { margin: .25em 0 .6em; padding-left: 1.5em; }
.penna-prose li { margin: .12em 0; }
.penna-prose ul[data-list-char="◦"] { list-style-type: "◦  "; }
.penna-prose ul[data-list-char="▪"] { list-style-type: "▪  "; }
.penna-prose ul[data-list-char="✓"] { list-style-type: "✓  "; }
.penna-prose ul[data-list-char="—"] { list-style-type: "—  "; }
.penna-prose ol[data-num-format="lower-alpha"] { list-style-type: lower-alpha; }
.penna-prose ol[data-num-format="upper-alpha"] { list-style-type: upper-alpha; }
.penna-prose ol[data-num-format="lower-roman"] { list-style-type: lower-roman; }
.penna-prose ol[data-num-format="upper-roman"] { list-style-type: upper-roman; }
.penna-prose ol[data-num-format="cjk"], .penna-prose ol[data-num-format="cjk-ideographic"] { list-style-type: cjk-ideographic; }
.penna-prose ol[data-num-format="cjk-decimal"] { list-style-type: cjk-decimal; }
@counter-style penna-dec-dunhao { system: extends decimal; suffix: "、"; }
@counter-style penna-cjk-dunhao { system: extends cjk-decimal; suffix: "、"; }
@counter-style penna-cjkide-dunhao { system: extends cjk-ideographic; suffix: "、"; }
@counter-style penna-dec-full { system: extends decimal; suffix: "．"; }
@counter-style penna-dec-dot { system: extends decimal; suffix: ". "; }
@counter-style penna-dec-paren { system: extends decimal; prefix: "（"; suffix: "）"; }
@counter-style penna-cjk-paren { system: extends cjk-decimal; prefix: "（"; suffix: "）"; }
@counter-style penna-alpha-dunhao { system: extends lower-alpha; suffix: "、"; }
@counter-style penna-alpha-paren { system: extends lower-alpha; prefix: "（"; suffix: "）"; }
.penna-prose ol[data-list-suffix="、"]:not([data-num-format="cjk-decimal"]):not([data-num-format="cjk"]):not([data-num-format="cjk-ideographic"]):not([data-num-format="lower-alpha"]) { list-style-type: penna-dec-dunhao; }
.penna-prose ol[data-num-format="cjk-decimal"][data-list-suffix="、"] { list-style-type: penna-cjk-dunhao; }
.penna-prose ol[data-num-format="cjk"][data-list-suffix="、"], .penna-prose ol[data-num-format="cjk-ideographic"][data-list-suffix="、"] { list-style-type: penna-cjkide-dunhao; }
.penna-prose ol[data-num-format="lower-alpha"][data-list-suffix="、"] { list-style-type: penna-alpha-dunhao; }
.penna-prose ol[data-list-suffix="．"] { list-style-type: penna-dec-full; }
.penna-prose ol[data-list-suffix="."] { list-style-type: penna-dec-dot; }
.penna-prose ol[data-num-format="cjk-decimal"][data-list-suffix="）"] { list-style-type: penna-cjk-paren; }
.penna-prose ol[data-num-format="lower-alpha"][data-list-suffix="）"] { list-style-type: penna-alpha-paren; }
.penna-prose ol[data-list-suffix="）"]:not([data-num-format="cjk-decimal"]):not([data-num-format="lower-alpha"]) { list-style-type: penna-dec-paren; }
.penna-prose blockquote { margin: .5em 0; padding: .2em 0 .2em 1em; border-left: 2pt solid #cbd2e0; color: #5c6578; }
.penna-prose pre { margin: .5em 0; padding: .6em .8em; background: #f5f7fb; border: .35pt solid #e3e7f0; white-space: pre-wrap; font-family: "Cascadia Code", Consolas, monospace; font-size: 9.5pt; line-height: 1.6; }
.penna-prose code { padding: 0 .15em; background: #f5f7fb; font-family: "Cascadia Code", Consolas, monospace; font-size: .92em; }
.penna-prose hr { border: 0; border-top: .6pt solid #d5dbe9; margin: 1em 0; }
.penna-prose a { color: #3b5bdb; text-decoration: underline; }
.penna-prose img { max-width: 100%; height: auto; display: block; margin: .5em 0; }
.penna-prose img[data-align="left"] { margin-left: 0; margin-right: auto; }
.penna-prose img[data-align="center"] { margin-left: auto; margin-right: auto; }
.penna-prose img[data-align="right"] { margin-left: auto; margin-right: 0; }
.penna-prose table { width: 100%; border-collapse: collapse; margin: 4px 0 13px; table-layout: fixed; }
.penna-prose th, .penna-prose td { border: 1px solid #d3d9e5; padding: 5px 7px; vertical-align: top; }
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
/* 多栏（docx w:cols）：块整块换栏，和导出版式测量（break-inside: avoid）保持一致 */
.penna-prose.penna-cols { column-count: var(--cols); column-gap: var(--colgap); column-fill: auto; height: 100%; }
.penna-prose.penna-cols > * { break-inside: avoid; page-break-inside: avoid; }
.page.measure-page .measure-content .penna-prose.penna-measure-cols { width: var(--colw); }
@page { size: var(--page-size); margin: 0; }
/* 量版页：不限高、不裁切，仅供导出前测量每个块的真实高度 */
.page.measure-page { height: auto; overflow: visible; }
.page.measure-page .page-content { position: static; height: auto; width: auto; overflow: visible; margin: var(--ct, var(--mt)) var(--mr) var(--mb) var(--ml); }
@media screen { body { padding: 24px 0 40px; } .page { box-shadow: 0 1px 2px rgba(31,36,48,.06), 0 14px 34px rgba(31,36,48,.10); } }
@media print { body { background: #fff; padding: 0; } .page { margin: 0; box-shadow: none; } }
`;

export function buildPageHtml({ root, page, pages, blockPages, title, measure }: PageHtmlInput): string {
  const blocks = Array.from(root.children).filter((element) => {
    if (!(element instanceof HTMLElement)) return false;
    return element.tagName !== "BR";
  }) as HTMLElement[];
  const pageOf = (index: number) => Math.min(Math.max(1, blockPages[index] ?? pages), Math.max(1, pages));
  const groups: { nodes: string[] }[] = Array.from({ length: measure ? 1 : Math.max(1, pages) }, () => ({ nodes: [] }));
  blocks.forEach((block, index) => {
    const clone = block.cloneNode(true) as HTMLElement;
    // 分页标记是挂在一个真实段落上的装饰（page-gap 类 + padding-top 撑开分页），
    // 这里要把装饰去掉但不能把段落本身丢掉，否则每页第一段会整段消失。
    if (clone.classList.contains("page-gap")) {
      clone.classList.remove("page-gap");
      clone.style.paddingTop = "0";
      clone.removeAttribute("data-page");
    }
    clone.querySelectorAll(".page-gap").forEach((gap) => {
      const element = gap as HTMLElement;
      element.classList.remove("page-gap");
      element.style.paddingTop = "0";
      element.removeAttribute("data-page");
    });
    // 段落自己的字体（strut）必须和正文 run 一致，否则两种字体的行盒高度不一样，
    // 每行会多出 0.6~1.3px，整页就少排两三行、和 Word 的分页对不上。
    if (/^(P|H[1-6]|LI|BLOCKQUOTE)$/.test(clone.tagName)) {
      const firstStyled = clone.querySelector('span[style*="font-family"], span[style*="font-size"]') as HTMLElement | null;
      if (firstStyled) {
        if (firstStyled.style.fontFamily) clone.style.fontFamily = firstStyled.style.fontFamily;
        if (firstStyled.style.fontSize) clone.style.fontSize = firstStyled.style.fontSize;
      }
    }
    clone.querySelectorAll(".column-resize-handle").forEach((handle) => handle.remove());    clone.querySelectorAll(".resize-cursor").forEach((node) => node.classList.remove("resize-cursor"));
    clone.querySelectorAll("[contenteditable]").forEach((node) => node.removeAttribute("contenteditable"));
    clone.querySelectorAll(".ProseMirror-selectednode, .selectedCell, .is-editor-empty").forEach((node) => {
      node.classList.remove("ProseMirror-selectednode", "selectedCell", "is-editor-empty");
    });
    clone.querySelectorAll("span.doc-comment").forEach((span) => {
      const text = Array.from(span.childNodes);
      span.replaceWith(...text);
    });
    clone.classList.remove("ProseMirror-selectednode");
    clone.setAttribute("data-block-index", String(index));
    groups[measure ? 0 : pageOf(index) - 1].nodes.push(clone.outerHTML);
  });

  const cols = pageColumnCount(page);
  const colGap = pageColumnGapMm(page);
  const colWidth = pageColumnWidthMm(page);

  const pageMarkup = groups
    .map((group, index) => {
      // 原稿没有页眉时留空：Word 里没页眉就是一整块空白，塞标题会改变版面高度
      const headerRaw = page.headerFirst && index === 0
        ? page.firstHeader || page.header || ""
        : page.evenOdd && index % 2 === 1
          ? page.evenHeader || page.header || ""
          : page.header || "";
      const header = escapeHtml(headerRaw || " ");
      const footer = escapeHtml(footerText(page, index, groups.length));
      const multi = cols > 1;
      if (measure) {
        return `<section class="page measure-page">
  <div class="page-content measure-content"><div class="penna-prose${multi ? " penna-measure-cols" : ""}">${group.nodes.join("")}</div></div>
</section>`;
      }
      return `<section class="page">
  ${headerRaw ? `<div class="page-header"><span>${header}</span></div>` : ""}
  <div class="page-content"><div class="penna-prose${multi ? " penna-cols" : ""}">${group.nodes.join("")}</div></div>
  ${footer === "" ? "" : `<div class="page-footer"><span>${footer}</span></div>`}
</section>`;
    })
    .join("\n");

  const headerDistance = page.headerDistanceMm ?? Math.max(4, page.marginTopMm - 7);
  const footerDistance = page.footerDistanceMm ?? Math.max(6, page.marginBottomMm - 3);
  const headerTop = headerDistance.toFixed(2);
  const footerTop = (page.heightMm - footerDistance - 5).toFixed(2);
  // Word 的页眉常落在上边距以外，正文会被页眉顶下去：正文起点取「上边距」和「页眉底 + 一点间距」的较大值
  const contentTop = page.header
    ? Math.max(page.marginTopMm, headerDistance + 8).toFixed(2)
    : page.marginTopMm.toFixed(2);

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title || "Penna 文档")}</title>
<style>:root { --page-w: ${page.widthMm}mm; --page-h: ${page.heightMm}mm; --page-size: ${page.widthMm}mm ${page.heightMm}mm; --mt: ${page.marginTopMm}mm; --mb: ${page.marginBottomMm}mm; --ml: ${page.marginLeftMm}mm; --mr: ${page.marginRightMm}mm; --header-top: ${headerTop}mm; --footer-top: ${footerTop}mm; --ct: ${contentTop}mm; --footer-justify: ${footerAlign(page)}; --cols: ${cols}; --colgap: ${colGap}mm; --colw: ${colWidth}mm; }
${documentCss}</style>
</head>
<body>
${pageMarkup}
</body>
</html>`;
}
