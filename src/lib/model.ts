import type { JSONContent } from "@tiptap/core";

export type PageNumberAlign = "left" | "center" | "right";

export type FooterMode = "both" | "page" | "none";

export const FOOTER_TEMPLATE: Record<FooterMode, string> = {
  both: "第 {page} 页 / 共 {pages} 页",
  page: "{page}",
  none: "",
};

export type PageSettings = {
  paper: string;
  widthMm: number;
  heightMm: number;
  marginTopMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  marginRightMm: number;
  header: string;
  /** 页眉距页边距离（mm，对应 docx 的 w:header）；缺省时按上边距推算 */
  headerDistanceMm?: number;
  /** 页脚距页边距离（mm，对应 docx 的 w:footer） */
  footerDistanceMm?: number;
  /** 分栏数（对应 docx 的 w:cols/@w:num），1 为不分栏 */
  columns?: number;
  /** 分栏间距（mm，对应 docx 的 w:cols/@w:space 或 w:col/@w:space） */
  columnGapMm?: number;
  headerFont?: string;
  headerSize?: number;
  headerBold?: boolean;
  headerAlign?: "left" | "center" | "right";
  footer: string;
  footerMode: FooterMode;
  headerFirst: boolean;
  firstHeader: string;
  evenOdd: boolean;
  evenHeader: string;
  pageNumberAlign: PageNumberAlign;
  showPageNumber: boolean;
  showRuler: boolean;
  trackChanges: boolean;
  revisionAuthor: string;
  watermark: string;
  watermarkColor: string;
  watermarkOpacity: number;
  watermarkTiled: boolean;
  pageBorder: "none" | "box" | "shadow" | "double";
  pageBorderWidth: number;
  pageBorderColor: string;
  pageColor: string;
  theme: string;
};

export type PaperPreset = { name: string; widthMm: number; heightMm: number };

export const PAPER_PRESETS: PaperPreset[] = [
  { name: "A4", widthMm: 210, heightMm: 297 },
  { name: "A5", widthMm: 148, heightMm: 210 },
  { name: "B5", widthMm: 176, heightMm: 250 },
  { name: "Letter", widthMm: 215.9, heightMm: 279.4 },
];

export type DocumentPackage = {
  document: JSONContent;
  page: PageSettings;
  title: string;
  path: string | null;
  comments: CommentThread[];
};

export type CommentReply = {
  id: string;
  body: string;
  createdAt: number;
};

export type CommentThread = {
  id: string;
  quote: string;
  body: string;
  resolved: boolean;
  createdAt: number;
  replies: CommentReply[];
};

export const EMPTY_COMMENTS: CommentThread[] = [];

export type RecentDocument = {
  path: string;
  title: string;
  words: number;
  updated: number;
};

export const A4_PAGE: PageSettings = {
  paper: "A4",
  widthMm: 210,
  heightMm: 297,
  marginTopMm: 20,
  marginBottomMm: 20,
  marginLeftMm: 25,
  marginRightMm: 25,
  header: "",
  footer: "第 {page} 页 / 共 {pages} 页",
  footerMode: "both",
  headerFirst: false,
  firstHeader: "",
  evenOdd: false,
  evenHeader: "",
  pageNumberAlign: "center",
  showPageNumber: true,
  showRuler: true,
  trackChanges: false,
  revisionAuthor: "",
  watermark: "",
  watermarkColor: "#c0c0c0",
  watermarkOpacity: 50,
  watermarkTiled: false,
  pageBorder: "none",
  pageBorderWidth: 1,
  pageBorderColor: "#808080",
  pageColor: "",
  theme: "classic",
};

export const EMPTY_DOCUMENT: JSONContent = {
  type: "doc",
  content: [{ type: "paragraph" }],
};

export const MM_TO_PX = 96 / 25.4;

export type PageMetrics = {
  pageWidth: number;
  pageHeight: number;
  marginX: number;
  marginY: number;
  marginBottom: number;
  contentWidth: number;
  contentHeight: number;
  /** 分栏数（1 = 单栏） */
  columns: number;
  /** 分栏间距（px） */
  columnGap: number;
  /** 单栏宽度（px） */
  columnWidth: number;
};

/** 分栏数：1 表示普通单栏文档 */
export function pageColumnCount(page: PageSettings) {
  return Math.min(6, Math.max(1, Math.round(page.columns ?? 1)));
}

/** 分栏间距（mm）：缺省按 Word 常见的 12.7mm（0.5 英寸） */
export function pageColumnGapMm(page: PageSettings) {
  const gap = page.columnGapMm ?? 0;
  return gap > 0 ? gap : 12.7;
}

/** 单栏宽度（mm），不分栏时就是正文宽度 */
export function pageColumnWidthMm(page: PageSettings) {
  const count = pageColumnCount(page);
  const contentWidth = page.widthMm - page.marginLeftMm - page.marginRightMm;
  if (count <= 1) return contentWidth;
  return Math.max(10, (contentWidth - pageColumnGapMm(page) * (count - 1)) / count);
}

export function pageMetrics(page: PageSettings) {
  const pageWidth = Math.round(page.widthMm * MM_TO_PX);
  const pageHeight = Math.round(page.heightMm * MM_TO_PX);
  const marginX = Math.round(page.marginLeftMm * MM_TO_PX);
  const marginY = Math.round(page.marginTopMm * MM_TO_PX);
  const marginBottom = Math.round(page.marginBottomMm * MM_TO_PX);
  const contentWidth = pageWidth - marginX * 2;
  const columns = pageColumnCount(page);
  const columnGap = pageColumnGapMm(page) * MM_TO_PX;
  const columnWidth = columns > 1 ? Math.max(60, (contentWidth - columnGap * (columns - 1)) / columns) : contentWidth;
  return {
    pageWidth,
    pageHeight,
    marginX,
    marginY,
    marginBottom,
    contentWidth,
    contentHeight: pageHeight - marginY - marginBottom,
    columns,
    columnGap,
    columnWidth,
  };
}

export function countText(text: string) {
  const cjk = text.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g)?.length ?? 0;
  const latin = text.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g)?.length ?? 0;
  return {
    words: cjk + latin,
    chars: text.replace(/\s/g, "").length,
  };
}

export function formatTime(value: number) {
  const date = new Date(value);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  const pad = (n: number) => String(n).padStart(2, "0");
  if (sameDay) return `今天 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const RECENT_KEY = "penna:recent";

export function loadRecent(): RecentDocument[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as RecentDocument[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && typeof item.path === "string" && typeof item.title === "string").slice(0, 8);
  } catch {
    return [];
  }
}

export function rememberRecent(entry: RecentDocument) {
  const next = [entry, ...loadRecent().filter((item) => item.path !== entry.path)].slice(0, 8);
  localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  return next;
}

export function forgetRecent(path: string) {
  const next = loadRecent().filter((item) => item.path !== path);
  localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  return next;
}

export function titleFromPath(path: string) {
  const name = path.split(/[\\/]/).filter(Boolean).pop() ?? "未命名文档";
  return name.replace(/\.[^.]+$/, "");
}
