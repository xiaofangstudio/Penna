import { Extension } from "@tiptap/core";
import type { Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export type PageGap = {
  pos: number;
  nodeSize: number;
  gap: number;
  page: number;
};

export const pageGapPluginKey = new PluginKey<DecorationSet>("pennaPageGaps");

export function setPageGaps(editor: Editor, gaps: PageGap[]) {
  const tr = editor.state.tr.setMeta(pageGapPluginKey, { gaps }).setMeta("addToHistory", false);
  editor.view.dispatch(tr);
}

export const PageGaps = Extension.create({
  name: "pennaPageGaps",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: pageGapPluginKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, previous) {
            const meta = tr.getMeta(pageGapPluginKey) as { gaps?: PageGap[] } | undefined;
            if (meta && Array.isArray(meta.gaps)) {
              const decorations = meta.gaps
                .filter((item) => item.gap > 0.5)
                .map((item) =>
                  Decoration.node(item.pos, item.pos + item.nodeSize, {
                    class: "page-gap",
                    "data-page": String(item.page),
                    style: `padding-top:${Math.round(item.gap * 100) / 100}px`,
                  }),
                );
              return DecorationSet.create(tr.doc, decorations);
            }
            if (tr.docChanged) return previous.map(tr.mapping, tr.doc);
            return previous;
          },
        },
        props: {
          decorations(state) {
            return pageGapPluginKey.getState(state) ?? DecorationSet.empty;
          },
        },
      }),
    ];
  },
});
