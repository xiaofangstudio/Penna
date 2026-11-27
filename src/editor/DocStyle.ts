import { Extension, type Editor } from "@tiptap/core";
import type { Node as PMNode, NodeType } from "@tiptap/pm/model";
import { isBlockStyle, styleBaseLevel, styleCss, type BlockStyle } from "../lib/styles";

type StyleAttrs = Record<string, unknown> & { customStyle?: BlockStyle | null };

function parseStyle(element: HTMLElement): BlockStyle | null {
  const raw = element.getAttribute("data-penna-style");
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return isBlockStyle(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function renderStyle(attributes: StyleAttrs) {
  const style = attributes.customStyle;
  if (!isBlockStyle(style)) return {};
  return {
    "data-penna-style": JSON.stringify(style),
    "data-style-name": style.name,
    style: styleCss(style),
  };
}

export const DocStyled = Extension.create({
  name: "docStyled",
  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading"],
        attributes: {
          customStyle: {
            default: null,
            parseHTML: (element: HTMLElement) => parseStyle(element),
            renderHTML: (attributes: StyleAttrs) => renderStyle(attributes),
          },
        },
      },
    ];
  },
});

function targetType(editor: Editor, style: BlockStyle | null): NodeType | null {
  if (!style) return null;
  const level = styleBaseLevel(style.base);
  return level ? editor.state.schema.nodes.heading : editor.state.schema.nodes.paragraph;
}

function targetAttrs(node: PMNode, type: NodeType, style: BlockStyle | null) {
  const attrs: Record<string, unknown> = {};
  for (const [key, spec] of Object.entries(type.spec.attrs ?? {})) {
    const value = spec as { default?: unknown } | null;
    if (value && "default" in value) attrs[key] = value.default;
  }
  if (node.attrs.textAlign) attrs.textAlign = node.attrs.textAlign;
  if (style) attrs.textAlign = style.align;
  if (type.name === "heading") attrs.level = style ? styleBaseLevel(style.base) : node.attrs.level ?? 1;
  attrs.customStyle = style;
  return attrs;
}

type BlockHit = { pos: number; node: PMNode };

function collectBlocks(doc: PMNode, from: number, to: number, styleId?: string) {
  const hits: BlockHit[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock || (node.type.name !== "paragraph" && node.type.name !== "heading")) return;
    if (styleId) {
      const current = node.attrs.customStyle as BlockStyle | null;
      if (!current || current.id !== styleId) return;
    } else if (!(pos < to && pos + node.nodeSize > from) && !(from === to && pos < from && pos + node.nodeSize > from)) {
      return;
    }
    hits.push({ pos, node });
  });
  return hits;
}

function applyHits(editor: Editor, hits: BlockHit[], style: BlockStyle | null) {
  if (!hits.length) return false;
  const tr = editor.state.tr;
  for (const hit of hits) {
    const type = targetType(editor, style) ?? hit.node.type;
    tr.setNodeMarkup(hit.pos, type, targetAttrs(hit.node, type, style));
  }
  editor.view.dispatch(tr);
  editor.view.focus();
  return true;
}

export function applyBlockStyle(editor: Editor, style: BlockStyle | null) {
  const { from, to } = editor.state.selection;
  return applyHits(editor, collectBlocks(editor.state.doc, from, to), style);
}

export function updateStyledBlocks(editor: Editor, style: BlockStyle) {
  return applyHits(editor, collectBlocks(editor.state.doc, 0, editor.state.doc.content.size, style.id), style);
}

export function removeStyledBlocks(editor: Editor, styleId: string) {
  return applyHits(editor, collectBlocks(editor.state.doc, 0, editor.state.doc.content.size, styleId), null);
}

export function currentBlockStyle(editor: Editor | null): BlockStyle | null {
  if (!editor) return null;
  const node = editor.state.selection.$from.parent;
  if (node.type.name !== "paragraph" && node.type.name !== "heading") return null;
  const style = node.attrs.customStyle as BlockStyle | null;
  return isBlockStyle(style) ? style : null;
}

export function collectDocumentStyles(doc: PMNode): BlockStyle[] {
  const styles: BlockStyle[] = [];
  doc.descendants((node) => {
    if (node.type.name !== "paragraph" && node.type.name !== "heading") return;
    const style = node.attrs.customStyle as BlockStyle | null;
    if (isBlockStyle(style) && !styles.some((item) => item.id === style.id)) styles.push(style);
  });
  return styles;
}

export function hasBlockStyle(node: PMNode, styleId: string) {
  const style = node.attrs.customStyle as BlockStyle | null;
  return Boolean(style && style.id === styleId);
}
