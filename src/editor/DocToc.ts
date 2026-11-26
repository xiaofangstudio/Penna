import { Node } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";

export type TocItem = {
  text: string;
  level: number;
  page: number;
  ordinal: number;
};

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    docToc: {
      insertToc: (items: TocItem[]) => ReturnType;
      refreshToc: (items: TocItem[]) => ReturnType;
    };
  }
}

export const DocToc = Node.create({
  name: "docToc",
  group: "block",
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      items: {
        default: [] as TocItem[],
        parseHTML: (element) => {
          const raw = element.getAttribute("data-toc-items");
          if (!raw) return [];
          try {
            const parsed = JSON.parse(raw) as TocItem[];
            return Array.isArray(parsed) ? parsed : [];
          } catch {
            return [];
          }
        },
        renderHTML: (attributes) => ({
          "data-toc-items": JSON.stringify(attributes.items ?? []),
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-doc-toc="true"]' }];
  },

  renderHTML({ node }) {
    const items = (node.attrs.items ?? []) as TocItem[];
    return [
      "div",
      { class: "doc-toc", "data-doc-toc": "true" },
      ["div", { class: "doc-toc-title" }, "目录"],
      ...items.map((item) => [
        "div",
        {
          class: `doc-toc-row level-${item.level}`,
          "data-toc-ordinal": String(item.ordinal),
          title: `跳转到 ${item.text}`,
        },
        ["span", { class: "doc-toc-text" }, item.text],
        ["span", { class: "doc-toc-page" }, String(item.page)],
      ]),
    ];
  },

  addCommands() {
    return {
      insertToc:
        (items) =>
        ({ state, dispatch }) => {
          const node = state.schema.nodes[this.name]?.create({ items });
          if (!node) return false;
          const tr = state.tr.insert(0, node);
          tr.setSelection(TextSelection.near(tr.doc.resolve(node.nodeSize))).scrollIntoView();
          if (dispatch) dispatch(tr);
          return true;
        },
      refreshToc:
        (items) =>
        ({ state, dispatch }) => {
          let found = false;
          const tr = state.tr;
          state.doc.descendants((node, pos) => {
            if (node.type.name !== this.name) return;
            found = true;
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, items });
          });
          if (found && dispatch) dispatch(tr.setMeta("addToHistory", false));
          return found;
        },
    };
  },
});
