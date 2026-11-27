export type StyleBase = "body" | "h1" | "h2" | "h3";

export type BlockStyle = {
  id: string;
  name: string;
  base: StyleBase;
  fontFamily: string;
  fontSize: number;
  color: string;
  bold: boolean;
  italic: boolean;
  align: "left" | "center" | "right" | "justify";
  lineHeight: number;
  before: number;
  after: number;
};

export const STYLE_FONTS = [
  { label: "宋体", value: '"Songti SC", "SimSun", "Noto Serif CJK SC", serif' },
  { label: "黑体", value: '"Heiti SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif' },
  { label: "楷体", value: '"Kaiti SC", "KaiTi", "Noto Serif CJK SC", serif' },
  { label: "仿宋", value: '"FangSong", "STFangsong", "Noto Serif CJK SC", serif' },
  { label: "等线", value: '"DengXian", "Microsoft YaHei", sans-serif' },
];

export const STYLE_BASES: { label: string; value: StyleBase; level: number }[] = [
  { label: "正文", value: "body", level: 0 },
  { label: "标题 1", value: "h1", level: 1 },
  { label: "标题 2", value: "h2", level: 2 },
  { label: "标题 3", value: "h3", level: 3 },
];

const STYLE_KEY = "penna:styles:v1";
const MAX_STYLES = 24;

const DEFAULT_STYLES: BlockStyle[] = [
  {
    id: "ps-abstract",
    name: "摘要",
    base: "body",
    fontFamily: STYLE_FONTS[0].value,
    fontSize: 14,
    color: "#596273",
    bold: false,
    italic: false,
    align: "justify",
    lineHeight: 1.7,
    before: 0,
    after: 14,
  },
  {
    id: "ps-quote",
    name: "引文",
    base: "body",
    fontFamily: STYLE_FONTS[2].value,
    fontSize: 15,
    color: "#6b7280",
    bold: false,
    italic: false,
    align: "left",
    lineHeight: 1.8,
    before: 8,
    after: 8,
  },
  {
    id: "ps-subhead",
    name: "小标题",
    base: "h3",
    fontFamily: STYLE_FONTS[1].value,
    fontSize: 18,
    color: "#222733",
    bold: true,
    italic: false,
    align: "left",
    lineHeight: 1.35,
    before: 18,
    after: 8,
  },
];

export function styleBaseLevel(base: StyleBase) {
  return STYLE_BASES.find((item) => item.value === base)?.level ?? 0;
}

export function styleBaseLabel(base: StyleBase) {
  return STYLE_BASES.find((item) => item.value === base)?.label ?? "正文";
}

export function createStyleId() {
  return `ps-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function cloneStyle(style: BlockStyle, patch: Partial<BlockStyle> = {}): BlockStyle {
  return { ...style, ...patch };
}

export function isBlockStyle(value: unknown): value is BlockStyle {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<BlockStyle>;
  return (
    typeof item.id === "string" &&
    typeof item.name === "string" &&
    (item.base === "body" || item.base === "h1" || item.base === "h2" || item.base === "h3") &&
    typeof item.fontFamily === "string" &&
    typeof item.fontSize === "number" &&
    typeof item.color === "string" &&
    typeof item.bold === "boolean" &&
    typeof item.italic === "boolean" &&
    (item.align === "left" || item.align === "center" || item.align === "right" || item.align === "justify") &&
    typeof item.lineHeight === "number" &&
    typeof item.before === "number" &&
    typeof item.after === "number"
  );
}

export function normalizeStyle(style: BlockStyle): BlockStyle {
  return {
    ...style,
    name: style.name.trim().slice(0, 18) || "未命名样式",
    fontSize: Math.min(48, Math.max(9, Math.round(style.fontSize))),
    lineHeight: Math.min(3, Math.max(1, Number(style.lineHeight.toFixed(2)))),
    before: Math.min(120, Math.max(0, Math.round(style.before))),
    after: Math.min(120, Math.max(0, Math.round(style.after))),
  };
}

export function loadStyleBook(): BlockStyle[] {
  try {
    const raw = localStorage.getItem(STYLE_KEY);
    if (!raw) return DEFAULT_STYLES.map((item) => ({ ...item }));
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return DEFAULT_STYLES.map((item) => ({ ...item }));
    const valid = parsed.filter(isBlockStyle).map(normalizeStyle);
    return valid.length ? valid.slice(0, MAX_STYLES) : DEFAULT_STYLES.map((item) => ({ ...item }));
  } catch {
    return DEFAULT_STYLES.map((item) => ({ ...item }));
  }
}

export function saveStyleBook(styles: BlockStyle[]) {
  localStorage.setItem(STYLE_KEY, JSON.stringify(styles.slice(0, MAX_STYLES)));
}

export function mergeStyleBook(book: BlockStyle[], used: BlockStyle[]) {
  const map = new Map(book.map((style) => [style.id, style]));
  for (const style of used) if (!map.has(style.id)) map.set(style.id, style);
  return [...map.values()].slice(0, MAX_STYLES);
}

export function styleCss(style: BlockStyle) {
  return [
    `font-family:${style.fontFamily}`,
    `font-size:${style.fontSize}px`,
    `color:${style.color}`,
    `font-weight:${style.bold ? 700 : 400}`,
    `font-style:${style.italic ? "italic" : "normal"}`,
    `line-height:${style.lineHeight}`,
    `margin-top:${style.before}px`,
    `margin-bottom:${style.after}px`,
  ].join(";");
}

export function styleDetail(style: BlockStyle) {
  const font = STYLE_FONTS.find((item) => item.value === style.fontFamily)?.label ?? "字体";
  return `${styleBaseLabel(style.base)} · ${font} ${style.fontSize}px`;
}
