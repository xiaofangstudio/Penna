import type { PageSettings } from "../lib/model";
import { MM_TO_PX, pageColumnCount } from "../lib/model";
import { buildPageHtml } from "./pageHtml";

export type ExportHtmlInput = {
  root: HTMLElement;
  page: PageSettings;
  title: string;
  /** 量版失败时的兜底（编辑器自己的估算） */
  fallback?: { pages: number; blockPages: number[] };
};

const waitForAssets = async (doc: Document) => {
  try {
    await doc.fonts.ready;
  } catch {
    /* 字体接口不可用时直接量 */
  }
  const images = Array.from(doc.images);
  await Promise.all(
    images.map((image) =>
      image.complete
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            image.addEventListener("load", () => resolve(), { once: true });
            image.addEventListener("error", () => resolve(), { once: true });
          }),
    ),
  );
};

/** 导出正文区（正文起点到最小下边距之间）的可用高度，单位 px。 */
export function exportContentHeight(page: PageSettings): number {
  const headerDistance = page.headerDistanceMm ?? Math.max(4, page.marginTopMm - 7);
  // 页眉落在上边距以外时正文会被顶下去，量版高度必须用真实起点，否则分页会多排一两行
  const contentTop = page.header ? Math.max(page.marginTopMm, headerDistance + 8) : page.marginTopMm;
  return Math.round((page.heightMm - contentTop - page.marginBottomMm) * MM_TO_PX);
}

/**
 * 在已经写好导出样式的文档里，按块真实几何位置分页。
 * 块整块换页（多栏时整块换栏），和导出 CSS 的 break-inside 行为一致。
 */
export function paginateBlocks(doc: Document, contentHeight: number, columns = 1): number[] {
  const content = doc.querySelector<HTMLElement>(".measure-content");
  const flow = content?.firstElementChild as HTMLElement | null;
  if (!content || !flow) return [];
  const base = content.getBoundingClientRect().top;
  const blocks = Array.from(flow.children) as HTMLElement[];
  const pages: number[] = [];
  let cursor = 0;
  let previousBottom = 0;
  let page = 1;
  let col = 1;
  const cols = Math.max(1, Math.round(columns));
  blocks.forEach((block, index) => {
    const rect = block.getBoundingClientRect();
    const top = rect.top - base;
    const height = rect.height;
    const gapTop = index === 0 ? Math.max(0, top) : Math.max(0, top - previousBottom);
    if (cols > 1) {
      // 多栏：一页里有 cols 栏，每栏 contentHeight 高；块整块换栏（对应导出 CSS 的 break-inside: avoid）
      if (cursor > 0 && cursor + gapTop + height > contentHeight - 0.5) {
        col += 1;
        cursor = 0;
        if (col > cols) {
          col = 1;
          page += 1;
        }
      }
      cursor = (cursor > 0 ? cursor + gapTop : 0) + height;
      pages.push(page);
      previousBottom = rect.bottom - base;
      return;
    }
    if (index > 0 && cursor + gapTop + height > contentHeight - 0.5) {
      cursor = height;
      page += 1;
    } else {
      cursor += gapTop + height;
    }
    pages.push(page);
    previousBottom = rect.bottom - base;
  });
  return pages;
}

/**
 * 同步量版：把当前编辑器内容按导出样式写进隐藏 iframe，立刻读出每一块的页码。
 * 屏上分页（page-gap 装饰）与导出 PDF/HTML 共用这一份结果，保证两边页数一致。
 */
export function measureBlockPagesSync(root: HTMLElement, page: PageSettings, title: string): number[] {
  let html = "";
  try {
    html = buildPageHtml({ root, page, pages: 1, blockPages: [], title, measure: true });
  } catch {
    return [];
  }
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;left:-20000px;top:0;width:1200px;height:1600px;border:0;visibility:hidden;";
  document.body.appendChild(frame);
  try {
    const doc = frame.contentDocument;
    if (!doc) return [];
    // srcdoc 在 WebView 里可能被策略拦掉，用 document.write 最稳
    doc.open();
    doc.write(html);
    doc.close();
    return paginateBlocks(doc, exportContentHeight(page), pageColumnCount(page));
  } catch {
    return [];
  } finally {
    frame.remove();
  }
}

/**
 * 在隐藏 iframe 里按导出样式真实排版一遍，得到每一块属于第几页。
 * 编辑器里的行高和打印引擎有零点几像素的差异，用编辑器测出来的分页会在页底多吃进一行、把下一行裁掉。
 */
async function measurePages(measureHtml: string, contentHeight: number, columns = 1): Promise<number[]> {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;left:-20000px;top:0;width:1200px;height:1600px;border:0;visibility:hidden;";
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  if (!doc) {
    frame.remove();
    return [];
  }
  // srcdoc 在 WebView 里可能被策略拦掉，用 document.write 最稳
  doc.open();
  doc.write(measureHtml);
  doc.close();
  try {
    await waitForAssets(doc);
    return paginateBlocks(doc, contentHeight, columns);
  } finally {
    frame.remove();
  }
}

/** 导出用：先量版、再按量出来的位置分页，保证 PDF/HTML 与屏上看到的一致且不丢内容。 */
export async function buildExportHtml({ root, page, title, fallback }: ExportHtmlInput): Promise<string> {
  const measureHtml = buildPageHtml({ root, page, pages: 1, blockPages: [], title, measure: true });
  const contentHeight = exportContentHeight(page);
  let blockPages: number[] = [];
  try {
    blockPages = await measurePages(measureHtml, contentHeight, pageColumnCount(page));
  } catch {
    blockPages = [];
  }
  if (blockPages.length === 0 && fallback) {
    return buildPageHtml({ root, page, pages: fallback.pages, blockPages: fallback.blockPages, title });
  }
  const pages = Math.max(1, ...blockPages);
  return buildPageHtml({ root, page, pages, blockPages, title });
}