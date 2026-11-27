import { Extension, type Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export type SearchHit = { from: number; to: number };
export type SearchOptions = { ignoreWidth: boolean; wholeWord: boolean };
type SearchHighlightState = { hits: SearchHit[]; active: number };
type Segment = { start: number; end: number; from: number };

export const searchKey = new PluginKey<SearchHighlightState>("penna-search");

const normalizeChar = (char: string, ignoreWidth: boolean) => {
  let value = char;
  if (ignoreWidth) {
    const code = char.charCodeAt(0);
    if (code === 0x3000) value = " ";
    else if (code >= 0xff01 && code <= 0xff5e) value = String.fromCharCode(code - 0xfee0);
  }
  if (value >= "A" && value <= "Z") return value.toLowerCase();
  return value;
};

const normalizeText = (text: string, ignoreWidth: boolean) =>
  Array.from(text, (char) => normalizeChar(char, ignoreWidth)).join("");

const isWordChar = (char: string | undefined) => Boolean(char && /[\p{L}\p{N}_]/u.test(char));

const locate = (segments: Segment[], index: number, isEnd: boolean) => {
  for (const segment of segments) {
    if (index >= segment.start && index < segment.end) {
      return segment.from + (index - segment.start) + (isEnd ? 1 : 0);
    }
  }
  return null;
};

export function findMatches(doc: PMNode, query: string, options: SearchOptions): SearchHit[] {
  if (!query) return [];
  const needle = normalizeText(query, options.ignoreWidth);
  const hits: SearchHit[] = [];

  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;

    let text = "";
    const segments: Segment[] = [];
    node.descendants((child, childPos) => {
      if (child.isText && child.text) {
        const normalized = normalizeText(child.text, options.ignoreWidth);
        segments.push({ start: text.length, end: text.length + normalized.length, from: pos + childPos + 1 });
        text += normalized;
      } else if (child.isInline) {
        text += "\ufffc";
      }
      return true;
    });

    let index = text.indexOf(needle);
    while (index >= 0) {
      const before = text[index - 1];
      const after = text[index + needle.length];
      const startsWord = isWordChar(needle[0]);
      const endsWord = isWordChar(needle[needle.length - 1]);
      const leftOk = !options.wholeWord || !startsWord || !isWordChar(before);
      const rightOk = !options.wholeWord || !endsWord || !isWordChar(after);
      if (leftOk && rightOk) {
        const from = locate(segments, index, false);
        const to = locate(segments, index + needle.length - 1, true);
        if (from !== null && to !== null && to > from) hits.push({ from, to });
      }
      index = text.indexOf(needle, index + Math.max(1, needle.length));
    }
    return false;
  });

  return hits;
}

export function setSearchHighlights(editor: Editor, hits: SearchHit[], active: number) {
  if (editor.isDestroyed) return;
  editor.view.dispatch(editor.state.tr.setMeta(searchKey, { hits, active }));
}

export function clearSearchHighlights(editor: Editor) {
  setSearchHighlights(editor, [], -1);
}

export function scrollToSearchHit(editor: Editor, hit: SearchHit) {
  if (editor.isDestroyed) return;
  requestAnimationFrame(() => {
    if (editor.isDestroyed) return;
    try {
      const position = editor.view.domAtPos(hit.from);
      const element = position.node.nodeType === 3 ? position.node.parentElement : (position.node as HTMLElement);
      element?.scrollIntoView({ block: "center", behavior: "smooth" });
    } catch {
      // 位置在事务后失效时静默跳过，下一次查找会重新计算。
    }
  });
}

export const SearchHighlight = Extension.create({
  name: "searchHighlight",
  addProseMirrorPlugins() {
    return [
      new Plugin<SearchHighlightState>({
        key: searchKey,
        state: {
          init: () => ({ hits: [], active: -1 }),
          apply(transaction, value) {
            const meta = transaction.getMeta(searchKey) as SearchHighlightState | undefined;
            if (meta) return meta;
            if (transaction.docChanged) return { hits: [], active: -1 };
            return value;
          },
        },
        props: {
          decorations(state) {
            const current = searchKey.getState(state);
            if (!current || current.hits.length === 0) return null;
            const decorations = current.hits.map((hit, index) =>
              Decoration.inline(hit.from, hit.to, {
                class: index === current.active ? "search-hit search-hit-current" : "search-hit",
                "data-search-hit": String(index),
              }),
            );
            return DecorationSet.create(state.doc, decorations);
          },
        },
      }),
    ];
  },
});
