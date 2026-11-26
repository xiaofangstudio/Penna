import type { Editor } from "@tiptap/core";
import type { PageMetrics } from "../lib/model";
import { setPageGaps, type PageGap } from "./PageGaps";

export const PAGE_GAP_PX = 36;

const lastSignatures = new WeakMap<Editor, string>();

export function paginate(editor: Editor, metrics: PageMetrics) {
  const root = editor.view.dom;
  if (!root || !root.clientWidth) return { pages: 1, gaps: [] as PageGap[], blockPages: [] as number[] };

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
  clone.style.width = `${root.clientWidth}px`;
  clone.style.height = "auto";
  clone.style.maxHeight = "none";
  clone.style.overflow = "visible";
  clone.style.padding = "0";
  clone.style.margin = "0";
  clone.style.visibility = "hidden";
  clone.style.pointerEvents = "none";
  document.body.appendChild(clone);

  try {
    const base = clone.getBoundingClientRect().top;
    const blocks = Array.from(clone.children).filter((node) => node.tagName !== "BR");
    const gaps: PageGap[] = [];
    const blockPages: number[] = [];
    let cursor = 0;
    let previousBottom = 0;
    let page = 1;

    editor.state.doc.forEach((node, offset, index) => {
      const element = blocks[index];
      if (!element) return;
      const rect = element.getBoundingClientRect();
      const top = rect.top - base;
      const height = rect.height;
      const gapTop = index === 0 ? Math.max(0, top) : Math.max(0, top - previousBottom);

      if (index > 0 && cursor + gapTop + height > metrics.contentHeight - 0.5) {
        const padding =
          metrics.contentHeight - cursor + metrics.marginBottom + PAGE_GAP_PX + metrics.marginY - gapTop;
        gaps.push({ pos: offset, nodeSize: node.nodeSize, gap: padding, page });
        cursor = height;
        page += 1;
      } else {
        cursor += gapTop + height;
      }
      blockPages[index] = page;
      previousBottom = rect.bottom - base;
    });

    const signature = gaps.map((item) => `${item.pos}:${Math.round(item.gap)}`).join("|");
    if (signature !== lastSignatures.get(editor)) {
      lastSignatures.set(editor, signature);
      setPageGaps(editor, gaps);
    }
    return { pages: Math.max(1, page), gaps, blockPages };
  } finally {
    clone.remove();
  }
}
