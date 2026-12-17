import type { Editor } from "@tiptap/core";
import { pageMetrics, type PageSettings } from "../lib/model";
import { setPageGaps, type PageGap } from "./PageGaps";
import { measureBlockPagesSync } from "./exportPages";

export const PAGE_GAP_PX = 36;

const lastSignatures = new WeakMap<Editor, string>();

function makeMeasureClone(root: HTMLElement, width: number) {
  const clone = root.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(".page-gap").forEach((node) => {
    const element = node as HTMLElement;
    element.classList.remove("page-gap");
    element.style.paddingTop = "0";
    element.removeAttribute("data-page");
  });
  clone.style.position = "fixed";
  clone.style.left = "-10000px";
  clone.style.top = "0";
  clone.style.width = `${width}px`;
  clone.style.height = "auto";
  clone.style.maxHeight = "none";
  clone.style.overflow = "visible";
  clone.style.padding = "0";
  clone.style.margin = "0";
  clone.style.visibility = "hidden";
  clone.style.pointerEvents = "none";
  document.body.appendChild(clone);
  return clone;
}

/** 兜底：按编辑器自己的样式量一遍块高（导出量版失败时用）。 */
function legacyBlockPages(editor: Editor, root: HTMLElement, metrics: { contentHeight: number; columnWidth: number }, cols: number) {
  const blockPages: number[] = [];
  let page = 1;
  if (cols > 1) {
    const colClone = makeMeasureClone(root, Math.round(metrics.columnWidth));
    try {
      const base = colClone.getBoundingClientRect().top;
      const blocks = Array.from(colClone.children).filter((node) => node.tagName !== "BR");
      let col = 1;
      let cursor = 0;
      let previousBottom = 0;
      editor.state.doc.forEach((_node, _offset, index) => {
        const element = blocks[index];
        if (!element) return;
        const rect = element.getBoundingClientRect();
        const top = rect.top - base;
        const height = rect.height;
        const gapTop = index === 0 ? Math.max(0, top) : Math.max(0, top - previousBottom);
        if (cursor > 0 && cursor + gapTop + height > metrics.contentHeight - 0.5) {
          col += 1;
          cursor = 0;
          if (col > cols) {
            col = 1;
            page += 1;
          }
        }
        cursor = (cursor > 0 ? cursor + gapTop : 0) + height;
        blockPages[index] = page;
        previousBottom = rect.bottom - base;
      });
    } finally {
      colClone.remove();
    }
    return blockPages;
  }
  const clone = makeMeasureClone(root, root.clientWidth);
  try {
    const base = clone.getBoundingClientRect().top;
    const blocks = Array.from(clone.children).filter((node) => node.tagName !== "BR");
    let cursor = 0;
    let previousBottom = 0;
    editor.state.doc.forEach((_node, _offset, index) => {
      const element = blocks[index];
      if (!element) return;
      const rect = element.getBoundingClientRect();
      const top = rect.top - base;
      const height = rect.height;
      const gapTop = index === 0 ? Math.max(0, top) : Math.max(0, top - previousBottom);
      if (index > 0 && cursor + gapTop + height > metrics.contentHeight - 0.5) {
        cursor = height;
        page += 1;
      } else {
        cursor += gapTop + height;
      }
      blockPages[index] = page;
      previousBottom = rect.bottom - base;
    });
  } finally {
    clone.remove();
  }
  return blockPages;
}

/**
 * 屏上分页：块属于第几页由「导出同款量版引擎」决定（与导出的 PDF/HTML 页数一致），
 * 再按编辑器自己的排版把每页第一块用 padding 顶到下一页页顶。
 */
export function paginate(editor: Editor, page: PageSettings, title: string) {
  const metrics = pageMetrics(page);
  const root = editor.view.dom;
  if (!root || !root.clientWidth) return { pages: 1, gaps: [] as PageGap[], blockPages: [] as number[] };
  const cols = Math.max(1, Math.round(metrics.columns || 1));

  let blockPages: number[] = [];
  try {
    blockPages = measureBlockPagesSync(root, page, title);
  } catch {
    blockPages = [];
  }
  let nextBlockPages = blockPages;
  if (!nextBlockPages.length) nextBlockPages = legacyBlockPages(editor, root, metrics, cols);
  const pages = Math.max(1, ...nextBlockPages);

  const gaps: PageGap[] = [];
  const clone = makeMeasureClone(root, root.clientWidth);
  try {
    const base = clone.getBoundingClientRect().top;
    const blocks = Array.from(clone.children).filter((node) => node.tagName !== "BR");
    let cursor = 0;
    let previousBottom = 0;
    let shownPage = 1;
    editor.state.doc.forEach((node, offset, index) => {
      const element = blocks[index];
      if (!element) return;
      const rect = element.getBoundingClientRect();
      const top = rect.top - base;
      const height = rect.height;
      const gapTop = index === 0 ? Math.max(0, top) : Math.max(0, top - previousBottom);
      const target = nextBlockPages[index] ?? shownPage;
      if (index > 0 && target > shownPage) {
        const padding =
          metrics.contentHeight - cursor + metrics.marginBottom + PAGE_GAP_PX + metrics.marginY - gapTop;
        gaps.push({ pos: offset, nodeSize: node.nodeSize, gap: padding, page: shownPage });
        cursor = height;
        shownPage = target;
      } else {
        cursor += gapTop + height;
      }
      previousBottom = rect.bottom - base;
    });
  } finally {
    clone.remove();
  }

  const signature = gaps.map((item) => `${item.pos}:${Math.round(item.gap)}`).join("|");
  if (signature !== lastSignatures.get(editor)) {
    lastSignatures.set(editor, signature);
    setPageGaps(editor, gaps);
  }
  return { pages, gaps, blockPages: nextBlockPages };
}