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
  const css: string[] = [];
  const html: Record<string, string> = {};
  if (isBlockStyle(style)) {
    css.push(styleCss(style));
    html["data-penna-style"] = JSON.stringify(style);
    html["data-style-name"] = style.name;
  }
  const lineHeight = Number(attributes.lineHeight ?? 0);
  if (lineHeight > 0) css.push(`line-height:${lineHeight}`);
  const shading = typeof attributes.paraShading === "string" ? attributes.paraShading : "";
  if (shading) css.push(`background-color:${shading}`);
  const border = typeof attributes.paraBorder === "string" ? attributes.paraBorder : "none";
  const borderColor = typeof attributes.paraBorderColor === "string" ? attributes.paraBorderColor : "#b42318";
  if (border && border !== "none") {
    const cssBorder = border === "double" ? `3px double ${borderColor}` : border === "dashed" ? `1px dashed ${borderColor}` : `1px solid ${borderColor}`;
    css.push(`border:${cssBorder}`, "padding:2px 6px");
  }
  const indent = Number(attributes.paraIndent ?? 0);
  if (indent > 0) css.push(`margin-left:${indent * 24}px`);
  if (css.length) html.style = css.join(";");
  return html;
}

export type ParaAttrs = {
  lineHeight?: number | null;
  paraShading?: string | null;
  paraBorder?: string | null;
  paraBorderColor?: string | null;
  paraIndent?: number | null;
};

export type ParaAttrsResolved = {
  lineHeight: number;
  paraShading: string;
  paraBorder: string;
  paraBorderColor: string;
  paraIndent: number;
};

export function currentParagraphAttrs(editor: Editor | null): ParaAttrsResolved {
  const base: ParaAttrsResolved = { lineHeight: 0, paraShading: "", paraBorder: "none", paraBorderColor: "#b42318", paraIndent: 0 };
  if (!editor) return base;
  const node = editor.state.selection.$from.parent;
  if (node.type.name !== "paragraph" && node.type.name !== "heading") return base;
  return {
    lineHeight: Number(node.attrs.lineHeight ?? 0),
    paraShading: String(node.attrs.paraShading ?? ""),
    paraBorder: String(node.attrs.paraBorder ?? "none"),
    paraBorderColor: String(node.attrs.paraBorderColor ?? "#b42318"),
    paraIndent: Number(node.attrs.paraIndent ?? 0),
  };
}

export function setParagraphAttrs(editor: Editor, patch: ParaAttrs) {
  const { from, to } = editor.state.selection;
  const hits = collectBlocks(editor.state.doc, from, to);
  if (!hits.length) return false;
  const tr = editor.state.tr;
  for (const hit of hits) {
    tr.setNodeMarkup(hit.pos, hit.node.type, { ...hit.node.attrs, ...patch });
  }
  editor.view.dispatch(tr);
  editor.view.focus();
  return true;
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
          lineHeight: {
            default: 0,
            parseHTML: (element: HTMLElement) => Number(element.getAttribute("data-line-height") ?? 0) || 0,
            renderHTML: (attributes: StyleAttrs) => {
              const value = Number(attributes.lineHeight ?? 0);
              return value > 0 ? { "data-line-height": String(value) } : {};
            },
          },
          paraShading: {
            default: "",
            parseHTML: (element: HTMLElement) => element.getAttribute("data-para-shading") ?? "",
            renderHTML: (attributes: StyleAttrs) => {
              const value = typeof attributes.paraShading === "string" ? attributes.paraShading : "";
              return value ? { "data-para-shading": value } : {};
            },
          },
          paraBorder: {
            default: "none",
            parseHTML: (element: HTMLElement) => element.getAttribute("data-para-border") ?? "none",
            renderHTML: (attributes: StyleAttrs) => {
              const value = typeof attributes.paraBorder === "string" ? attributes.paraBorder : "none";
              const color = typeof attributes.paraBorderColor === "string" ? attributes.paraBorderColor : "#b42318";
              if (!value || value === "none") return { "data-para-border": "none" };
              return { "data-para-border": value, "data-para-border-color": color };
            },
          },
          paraBorderColor: {
            default: "#b42318",
            parseHTML: (element: HTMLElement) => element.getAttribute("data-para-border-color") ?? "#b42318",
            renderHTML: (attributes: StyleAttrs) => ({ "data-para-border-color": String(attributes.paraBorderColor ?? "#b42318") }),
          },
          paraIndent: {
            default: 0,
            parseHTML: (element: HTMLElement) => Number(element.getAttribute("data-para-indent") ?? 0) || 0,
            renderHTML: (attributes: StyleAttrs) => {
              const value = Number(attributes.paraIndent ?? 0);
              return { "data-para-indent": String(value) };
            },
          },
        },
      },
      {
        types: ["bulletList", "orderedList"],
        attributes: {
          bulletChar: {
            default: "•",
            parseHTML: (element: HTMLElement) => element.getAttribute("data-list-char") ?? "•",
            renderHTML: (attributes: StyleAttrs) => ({ "data-list-char": String(attributes.bulletChar ?? "•") }),
          },
          numFormat: {
            default: "decimal",
            parseHTML: (element: HTMLElement) => element.getAttribute("data-num-format") ?? "decimal",
            renderHTML: (attributes: StyleAttrs) => ({ "data-num-format": String(attributes.numFormat ?? "decimal") }),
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
