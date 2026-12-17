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
  const lineHeightPx = Number(attributes.lineHeightPx ?? 0);
  if (lineHeightPx > 0) css.push(`line-height:${lineHeightPx}px`);
  else if (lineHeight > 0) css.push(`line-height:${lineHeight}`);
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
  const leftIndent = attributes.leftIndent;
  if (typeof leftIndent === "number" && Number.isFinite(leftIndent)) css.push(`margin-left:${leftIndent}px`);
  const firstLine = attributes.firstLineIndent;
  if (typeof firstLine === "number" && Number.isFinite(firstLine)) css.push(`text-indent:${firstLine}px`);
  const spaceBefore = attributes.spaceBefore;
  if (typeof spaceBefore === "number" && Number.isFinite(spaceBefore)) css.push(`margin-top:${spaceBefore}px`);
  const spaceAfter = attributes.spaceAfter;
  if (typeof spaceAfter === "number" && Number.isFinite(spaceAfter)) css.push(`margin-bottom:${spaceAfter}px`);
  if (css.length) html.style = css.join(";");
  return html;
}

export type ParaAttrs = {
  lineHeight?: number | null;
  lineHeightPx?: number | null;
  lineRule?: string | null;
  pageBreakBefore?: boolean | null;
  paraShading?: string | null;
  paraBorder?: string | null;
  paraBorderColor?: string | null;
  paraIndent?: number | null;
  leftIndent?: number | null;
  firstLineIndent?: number | null;
  spaceBefore?: number | null;
  spaceAfter?: number | null;
};

export type ParaAttrsResolved = {
  lineHeight: number;
  paraShading: string;
  paraBorder: string;
  paraBorderColor: string;
  paraIndent: number;
  leftIndent: number;
  firstLineIndent: number;
  spaceBefore: number;
  spaceAfter: number;
};

export function currentParagraphAttrs(editor: Editor | null): ParaAttrsResolved {
  const base: ParaAttrsResolved = {
    lineHeight: 0,
    paraShading: "",
    paraBorder: "none",
    paraBorderColor: "#b42318",
    paraIndent: 0,
    leftIndent: 0,
    firstLineIndent: 0,
    spaceBefore: 0,
    spaceAfter: 0,
  };
  if (!editor) return base;
  const node = editor.state.selection.$from.parent;
  if (node.type.name !== "paragraph" && node.type.name !== "heading") return base;
  return {
    lineHeight: Number(node.attrs.lineHeight ?? 0),
    paraShading: String(node.attrs.paraShading ?? ""),
    paraBorder: String(node.attrs.paraBorder ?? "none"),
    paraBorderColor: String(node.attrs.paraBorderColor ?? "#b42318"),
    paraIndent: Number(node.attrs.paraIndent ?? 0),
    leftIndent: Number(node.attrs.leftIndent ?? 0),
    firstLineIndent: Number(node.attrs.firstLineIndent ?? 0),
    spaceBefore: Number(node.attrs.spaceBefore ?? 0),
    spaceAfter: Number(node.attrs.spaceAfter ?? 0),
  };
}

export function setParagraphAttrs(editor: Editor, patch: ParaAttrs) {
  const { from, to } = editor.state.selection;
  const hits = collectBlocks(editor.state.doc, from, to);
  if (!hits.length) return false;
  const tr = editor.state.tr;
  const effective = "lineHeight" in patch ? { ...patch, lineHeightPx: null } : patch;
  for (const hit of hits) {
    tr.setNodeMarkup(hit.pos, hit.node.type, { ...hit.node.attrs, ...effective });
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
          lineHeightPx: {
            default: null,
            parseHTML: (element: HTMLElement) =>
              element.hasAttribute("data-line-height-px") ? Number(element.getAttribute("data-line-height-px")) || 0 : null,
            renderHTML: (attributes: StyleAttrs) =>
              attributes.lineHeightPx === null || attributes.lineHeightPx === undefined
                ? {}
                : { "data-line-height-px": String(Number(attributes.lineHeightPx)) },
          },
          lineRule: {
            default: null,
            parseHTML: (element: HTMLElement) => element.getAttribute("data-line-rule") || null,
            renderHTML: (attributes: StyleAttrs) => {
              const value = typeof attributes.lineRule === "string" ? attributes.lineRule : "";
              return value ? { "data-line-rule": value } : {};
            },
          },
          pageBreakBefore: {
            default: false,
            parseHTML: (element: HTMLElement) => element.hasAttribute("data-page-break-before"),
            renderHTML: (attributes: StyleAttrs) =>
              attributes.pageBreakBefore ? { "data-page-break-before": "1" } : {},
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
          leftIndent: {
            default: null,
            parseHTML: (element: HTMLElement) =>
              element.hasAttribute("data-left-indent") ? Number(element.getAttribute("data-left-indent")) || 0 : null,
            renderHTML: (attributes: StyleAttrs) =>
              attributes.leftIndent === null || attributes.leftIndent === undefined
                ? {}
                : { "data-left-indent": String(Number(attributes.leftIndent)) },
          },
          firstLineIndent: {
            default: null,
            parseHTML: (element: HTMLElement) =>
              element.hasAttribute("data-first-line") ? Number(element.getAttribute("data-first-line")) || 0 : null,
            renderHTML: (attributes: StyleAttrs) =>
              attributes.firstLineIndent === null || attributes.firstLineIndent === undefined
                ? {}
                : { "data-first-line": String(Number(attributes.firstLineIndent)) },
          },
          spaceBefore: {
            default: null,
            parseHTML: (element: HTMLElement) =>
              element.hasAttribute("data-space-before") ? Number(element.getAttribute("data-space-before")) || 0 : null,
            renderHTML: (attributes: StyleAttrs) =>
              attributes.spaceBefore === null || attributes.spaceBefore === undefined
                ? {}
                : { "data-space-before": String(Number(attributes.spaceBefore)) },
          },
          spaceAfter: {
            default: null,
            parseHTML: (element: HTMLElement) =>
              element.hasAttribute("data-space-after") ? Number(element.getAttribute("data-space-after")) || 0 : null,
            renderHTML: (attributes: StyleAttrs) =>
              attributes.spaceAfter === null || attributes.spaceAfter === undefined
                ? {}
                : { "data-space-after": String(Number(attributes.spaceAfter)) },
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
          listSuffix: {
            default: "",
            parseHTML: (element: HTMLElement) => element.getAttribute("data-list-suffix") ?? "",
            renderHTML: (attributes: StyleAttrs) =>
              attributes.listSuffix ? { "data-list-suffix": String(attributes.listSuffix) } : {},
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
