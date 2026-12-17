import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { JSONContent } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import Placeholder from "@tiptap/extension-placeholder";
import Link from "@tiptap/extension-link";
import TextStyle from "@tiptap/extension-text-style";
import Color from "@tiptap/extension-color";
import Highlight from "@tiptap/extension-highlight";
import Superscript from "@tiptap/extension-superscript";
import Subscript from "@tiptap/extension-subscript";
import TextAlign from "@tiptap/extension-text-align";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import { DocTableCell } from "../editor/DocTable";
import type { PageMetrics, PageSettings } from "../lib/model";
import { countText, MM_TO_PX, pageMetrics, PAPER_PRESETS, type CommentThread } from "../lib/model";
import { PageGaps } from "../editor/PageGaps";
import { PAGE_GAP_PX, paginate } from "../editor/paginate";
import { DocImage } from "../editor/DocImage";
import { imageFileToDataUrl } from "../editor/imageFile";
import { DocToc, type TocItem } from "../editor/DocToc";
import { DocComment } from "../editor/DocComment";
import { DocStyled, applyBlockStyle, collectDocumentStyles, currentBlockStyle, currentParagraphAttrs, removeStyledBlocks, setParagraphAttrs, updateStyledBlocks } from "../editor/DocStyle";
import { CaptionLine, CrossRef, FootnoteList, FootnoteRef, addCaption, addFootnote, deleteFootnote, insertCrossRef, listCaptions, listFootnotes, renumberReferences, updateFootnote, type Caption, type Footnote } from "../editor/DocReference";
import { loadStyleBook, mergeStyleBook, saveStyleBook, styleDetail, type BlockStyle } from "../lib/styles";
import { convertChinese } from "../lib/zhConvert";
import { SearchHighlight, findMatches } from "../editor/search";
import { TextFx } from "../editor/TextFx";
import { buildExportHtml } from "../editor/exportPages";
import { Typography } from "../editor/Typography";
import { PennaMark } from "./BrandMark";
import { FormatBar } from "./FormatBar";
import { PagePanel } from "./PagePanel";
import { CommentsPanel } from "./CommentsPanel";
import { FindReplacePanel } from "./FindReplacePanel";
import { StylePanel } from "./StylePanel";
import { ReferencePanel } from "./ReferencePanel";
import { OutlinePane, type OutlineItem } from "./OutlinePane";
import { RevisionIns, RevisionDel, RevisionFormat, RevisionTracking, DocRevisionAttrs, listRevisions, acceptRevision, rejectRevision, acceptAllRevisions, rejectAllRevisions, jumpRevision, markSelectionIns, markSelectionDel, insertTrackedParagraph, applyTrackedFormat, annotateParagraphMark, revisionSummary as summarizeRevisions, type RevisionItem, type FormatSnapshot } from "../editor/DocRevision";
import { RevisionsPanel } from "./RevisionsPanel";
import { MailMergePanel } from "./MailMergePanel";
import { Icon } from "./Icons";

export type EditorHandle = {
  getJSON: () => JSONContent;
  getText: () => string;
  getHtml: () => string;
  focus: (at?: "end") => void;
  setText: (text: string) => void;
  setDocument: (json: JSONContent) => void;
  selectParagraph: (index: number) => boolean;
  selectImage: () => boolean;
  selectBlocks: (start: number, end: number) => boolean;
  insertToc: () => string;
  refreshToc: () => string;
  tocInfo: () => { count: number; items: TocItem[] };
  setHeadingText: (ordinal: number, text: string) => boolean;
  addComment: (body: string) => boolean;
  selectComment: (id: string) => boolean;
  commentMarks: () => { id: string; resolved: boolean }[];
  searchHits: (query: string, options: { ignoreWidth: boolean; wholeWord: boolean }) => { from: number; to: number }[];
  selectionText: () => string;
  getPageHtml: () => Promise<string>;
  addFootnote: (text: string) => boolean;
  footnotes: () => Footnote[];
  updateFootnote: (id: string, text: string) => boolean;
  deleteFootnote: (id: string) => boolean;
  addCaption: (kind: "图" | "表", text: string) => boolean;
  captions: () => Caption[];
  insertCrossRef: (id: string) => boolean;
  renumberReferences: () => void;
  outline: () => { count: number; items: OutlineItem[]; active: number | null; paneOpen: boolean };
  outlineJump: (ordinal: number) => boolean;
  outlineTogglePane: () => void;
  revisions: () => RevisionItem[];
  revisionSummary: () => { insertions: number; deletions: number; authors: string[]; total: number };
  revisionSetAuthor: (name: string) => void;
  revisionTrackInsert: (text: string) => boolean;
  revisionMarkIns: () => boolean;
  revisionMarkDel: () => boolean;
  revisionAccept: (id: string) => boolean;
  revisionReject: (id: string) => boolean;
  revisionAcceptAll: () => boolean;
  revisionRejectAll: () => boolean;
  revisionJump: (id: string) => boolean;
  revisionFormatChange: (patch: Partial<FormatSnapshot>) => boolean;
  revisionMarkPara: (kind: "ins" | "del") => boolean;
  applyStyle: (styleId: string) => boolean;
  insertSection: (kind: "nextPage" | "continuous", pgNumStart?: number) => boolean;
};

type SaveState = "idle" | "saving" | "saved" | "error";

type Props = {
  document: JSONContent;
  page: PageSettings;
  title: string;
  comments: CommentThread[];
  dirty: boolean;
  saveState: SaveState;
  savedAt: number | null;
  focusEnd?: boolean;
  dark: boolean;
  onChange: () => void;
  onToggleTheme: () => void;
  onCommentsChange: (next: CommentThread[]) => void;
  onPageChange: (page: PageSettings) => void;
  onSave: () => void;
  onOpen: () => void;
  onImportDocx: () => void;
  onExportDocx: () => void;
  onExportPdf: () => void;
  onExportHtml: () => void;
  onExportMarkdown: () => void;
  onPrint: () => void;
  onBack: () => void;
};

const STYLE_OPTIONS = [
  { label: "正文", detail: "宋体 · 16px", level: 0 },
  { label: "标题 1", detail: "黑体 · 30px", level: 1 },
  { label: "标题 2", detail: "黑体 · 24px", level: 2 },
  { label: "标题 3", detail: "黑体 · 19px", level: 3 },
  { label: "标题 4", detail: "黑体 · 17px", level: 4 },
  { label: "标题 5", detail: "黑体 · 15px", level: 5 },
  { label: "标题 6", detail: "黑体 · 13px", level: 6 },
  { label: "引用", detail: "左侧竖线 · 灰", level: -1 },
  { label: "代码块", detail: "等宽 · 浅灰底", level: -2 },
];

const RIBBON_TABS = ["开始", "插入", "设计", "布局", "引用", "邮件", "审阅", "视图", "导出"] as const;
type RibbonTab = (typeof RIBBON_TABS)[number];

function topLevelOffset(editor: any, pos: number): number | null {
  let found: number | null = null;
  editor.state.doc.forEach((node: any, offset: number) => {
    if (found === null && pos >= offset && pos <= offset + node.nodeSize) found = offset;
  });
  return found;
}

function RibbonGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rb-group">
      <div className="rb-group-body">{children}</div>
      <span className="rb-group-label">{label}</span>
    </div>
  );
}

function RibbonButton({
  icon,
  label,
  onClick,
  active = false,
  disabled = false,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <button className={`rb-large${active ? " active" : ""}`} onClick={onClick} disabled={disabled} title={label}>
      {icon}
      <span>{label}</span>
    </button>
  );
}

function RibbonChoice({ label, onClick, active = false, disabled = false }: { label: string; onClick: () => void; active?: boolean; disabled?: boolean }) {
  return (
    <button className={`rb-choice${active ? " active" : ""}`} onClick={onClick} disabled={disabled}>
      {label}
    </button>
  );
}


export const DocEditor = forwardRef<EditorHandle, Props>(function DocEditor(props, ref) {
  const { document: initialDocument, page, title, dirty, saveState, savedAt, focusEnd } = props;  const metrics = useMemo<PageMetrics>(() => pageMetrics(page), [page]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef(0);
  const [pages, setPages] = useState(1);
  const [currentPage, setCurrentPage] = useState(1);
  const [words, setWords] = useState(0);
  const [chars, setChars] = useState(0);
  const [selectedChars, setSelectedChars] = useState(0);
  const [styleOpen, setStyleOpen] = useState(false);
  const [stylePanelOpen, setStylePanelOpen] = useState(false);
  const [ribbonTab, setRibbonTab] = useState<RibbonTab>("开始");
  const [paraOpen, setParaOpen] = useState(false);
  const [tableOpen, setTableOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [styleBook, setStyleBook] = useState<BlockStyle[]>(() => loadStyleBook());
  const [activeStyleId, setActiveStyleId] = useState<string | null>(null);
  const [pageOpen, setPageOpen] = useState(false);
  const [commentOpen, setCommentOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [referenceOpen, setReferenceOpen] = useState(false);
  const [revisionOpen, setRevisionOpen] = useState(false);
  const [mailOpen, setMailOpen] = useState(false);
  const [designNotice, setDesignNotice] = useState("");
  const [activeComment, setActiveComment] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [imageBusy, setImageBusy] = useState(false);
  const [tocNotice, setTocNotice] = useState("");
  const [outlineOpen, setOutlineOpen] = useState(true);
  const [activeOrdinal, setActiveOrdinal] = useState<number | null>(null);
  const tocSyncRef = useRef(0);
  const noticeTimer = useRef(0);
  const fileRef = useRef<HTMLInputElement>(null);
  // 分栏文档（docx w:cols）：编辑器流是单栏的，屏上默认用「原样版式」iframe 显示真实分栏效果
  const multiColumn = Math.max(1, Math.round(page.columns ?? 1)) > 1;
  const previewFrameRef = useRef<HTMLIFrameElement>(null);
  const [previewHtml, setPreviewHtml] = useState("");
  const [layoutPreview, setLayoutPreview] = useState(true);
  useEffect(() => {
    setLayoutPreview(true);
    setPreviewHtml("");
  }, [props.title]);

  const selectionCharsOf = (current: any) => {
    try {
      const selection = current?.state?.selection;
      if (!selection || selection.empty) return 0;
      return current.state.doc.textBetween(selection.from, selection.to, " ", " ").replace(/\s/g, "").length;
    } catch {
      return 0;
    }
  };

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4, 5, 6] },
        codeBlock: { HTMLAttributes: { class: "doc-code" } },
      }),
      Underline,
      TextStyle,
      Typography,
      Color,
      Highlight.configure({ multicolor: true }),
      Superscript,
      Subscript,
      Link.configure({
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        HTMLAttributes: { class: "doc-link", target: "_blank", rel: "noopener noreferrer nofollow" },
      }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      DocStyled,
      DocRevisionAttrs,
      Table.configure({ resizable: true, allowTableNodeSelection: true }),
      TableRow,
      TableHeader,
      DocTableCell,
      DocImage.configure({ allowBase64: true, HTMLAttributes: { class: "doc-image" } }),
      DocToc,
      DocComment,
      RevisionIns,
      RevisionDel,
      RevisionFormat,
      RevisionTracking,
      FootnoteRef,
      FootnoteList,
      CaptionLine,
      CrossRef,
      TextFx,
      SearchHighlight,
      Placeholder.configure({ placeholder: "从这里开始写……" }),
      PageGaps,
    ],
    content: initialDocument,
    autofocus: false,
    editorProps: {
      attributes: {
        class: "penna-prose",
        spellcheck: "false",
      },
      handleClick(view, _pos, event) {
        const target = event.target as HTMLElement | null;
        const comment = target?.closest<HTMLElement>("[data-comment-id]");
        if (comment) {
          setActiveComment(comment.dataset.commentId ?? null);
          setCommentOpen(true);
          setFindOpen(false);
        }
        const row = target?.closest<HTMLElement>(".doc-toc-row");
        if (!row) return false;
        const ordinal = Number(row.dataset.tocOrdinal);
        if (!Number.isFinite(ordinal)) return false;
        let headingPos: number | null = null;
        let count = 0;
        view.state.doc.descendants((node, pos) => {
          if (node.type.name !== "heading") return;
          if (count === ordinal) headingPos = pos;
          count += 1;
        });
        if (headingPos === null) return false;
        const selection = TextSelection.near(view.state.doc.resolve((headingPos as number) + 1));
        view.dispatch(view.state.tr.setSelection(selection));
        view.focus();
        const scroll = view.dom.closest<HTMLElement>(".paper-scroll");
        const coords = view.coordsAtPos((headingPos as number) + 1);
        if (scroll && coords) {
          const scrollRect = scroll.getBoundingClientRect();
          const headingTop = coords.top - scrollRect.top + scroll.scrollTop;
          const cards = [...scroll.querySelectorAll<HTMLElement>(".page-card")];
          const pageTop = cards.reduce((top, card) => {
            const cardTop = card.getBoundingClientRect().top - scrollRect.top + scroll.scrollTop;
            return cardTop <= headingTop + 1 ? Math.max(top, cardTop) : top;
          }, 0);
          scroll.scrollTop = Math.max(0, pageTop - 8);
        }
        event.preventDefault();
        return true;
      },
    },
    onUpdate({ editor: current }) {
      const stats = countText(current.getText());
      setWords(stats.words);
      setChars(stats.chars);
      setSelectedChars(selectionCharsOf(current));
      props.onChange();
      setTick((value) => value + 1);
    },
    onSelectionUpdate({ editor: current }) {
      setSelectedChars(selectionCharsOf(current));
      setTick((value) => value + 1);
    },
    onTransaction() {
      setTick((value) => value + 1);
    },
  });

  const showTocNotice = (text: string) => {
    setTocNotice(text);
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setTocNotice(""), 2200);
  };

  const handleChineseConvert = async (direction: "tw" | "cn") => {
    if (!editor) return;
    const empty = editor.state.selection.empty;
    try {
      const changed = await convertChinese(editor, direction);
      if (changed === 0) {
        showTocNotice("这段文字不需要转换。");
        return;
      }
      showTocNotice(`${empty ? "全文" : "选区"}已转成${direction === "tw" ? "繁体" : "简体"} · ${changed} 处`);
    } catch (err) {
      showTocNotice(err instanceof Error ? err.message : "转换失败，稍后再试");
    }
  };

  const currentToc = () => {
    if (!editor) return { count: 0, items: [] as TocItem[] };
    let count = 0;
    let items: TocItem[] = [];
    editor.state.doc.descendants((node) => {
      if (node.type.name !== "docToc") return;
      count += 1;
      if (count === 1) items = (node.attrs.items ?? []) as TocItem[];
    });
    return { count, items };
  };

  const currentAuthor = (): string => (page.revisionAuthor ?? "").trim() || "本地用户";
  const paraAttrs = currentParagraphAttrs(editor);
  const applyPara = (patch: Record<string, unknown>) => {
    if (!editor) return;
    setParagraphAttrs(editor, patch);
    setTick((value) => value + 1);
  };
  const sortParagraphs = (asc: boolean) => {
    if (!editor) return;
    const { from, to } = editor.state.selection;
    const topLevel: { node: any; text: string; inside: boolean }[] = [];
    editor.state.doc.forEach((node, pos) => {
      if (node.type.name !== "paragraph" && node.type.name !== "heading") return;
      const inside = from !== to && pos >= from && pos + node.nodeSize <= to;
      topLevel.push({ node, text: node.textContent, inside });
    });
    const scoped = topLevel.filter((item) => item.inside);
    const target = scoped.length >= 2 ? scoped : topLevel;
    if (target.length < 2) return;
    const sortedText = target.map((item) => item.text).sort((a, b) => a.localeCompare(b, "zh-Hans-CN"));
    if (!asc) sortedText.reverse();
    const queue = [...sortedText];
    const ordered = topLevel.map((item) => {
      if (!target.includes(item)) return item.node;
      const text = queue.shift() ?? "";
      return editor.state.schema.nodes.paragraph.create(item.node.attrs, text ? editor.state.schema.text(text) : []);
    });
    const tr = editor.state.tr;
    tr.replaceWith(0, editor.state.doc.content.size, ordered);
    editor.view.dispatch(tr);
    editor.view.focus();
    setTick((value) => value + 1);
  };
  const revSummary = () => (editor ? summarizeRevisions(editor) : { insertions: 0, deletions: 0, authors: [] as string[], total: 0 });

  const collectOutline = (): OutlineItem[] => {
    if (!editor) return [];
    const items: OutlineItem[] = [];
    let ordinal = 0;
    editor.state.doc.forEach((node) => {
      if (node.type.name !== "heading") return;
      items.push({
        ordinal,
        level: Number(node.attrs.level ?? 1),
        text: node.textContent.trim() || "（空标题）",
      });
      ordinal += 1;
    });
    return items;
  };

  const resolveActive = () => {
    if (!editor) return;
    const scroll = scrollRef.current;
    if (!scroll) return;
    const headings = [...editor.view.dom.querySelectorAll("h1, h2, h3, h4, h5, h6")];
    const threshold = scroll.getBoundingClientRect().top + 120;
    let active: number | null = null;
    headings.forEach((node, index) => {
      if (node.getBoundingClientRect().top <= threshold) active = index;
    });
    setActiveOrdinal(active);
  };

  const jumpToHeading = (ordinal: number) => {
    if (!editor) return false;
    let headingPos: number | null = null;
    let count = 0;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name !== "heading") return;
      if (count === ordinal) headingPos = pos;
      count += 1;
    });
    if (headingPos === null) return false;
    const selection = TextSelection.near(editor.state.doc.resolve((headingPos as number) + 1));
    editor.view.dispatch(editor.state.tr.setSelection(selection));
    editor.view.focus();
    const scroll = scrollRef.current;
    const headings = [...editor.view.dom.querySelectorAll("h1, h2, h3, h4, h5, h6")];
    const target = headings[ordinal];
    if (scroll && target) {
      const scrollRect = scroll.getBoundingClientRect();
      const headingTop = target.getBoundingClientRect().top - scrollRect.top + scroll.scrollTop;
      scroll.scrollTop = Math.max(0, headingTop - 96);
    }
    setActiveOrdinal(ordinal);
    return true;
  };

  const makeTocItems = (blockPages: number[], totalPages: number) => {
    const items: TocItem[] = [];
    if (!editor) return items;
    const firstCard = document.querySelector(".page-card")?.getBoundingClientRect();
    const stride = metrics.pageHeight + PAGE_GAP_PX;
    const domPages = Array.from(editor.view.dom.querySelectorAll("h1, h2, h3, h4, h5, h6")).map((heading) =>
      firstCard ? Math.floor((heading.getBoundingClientRect().top - firstCard.top + 2) / stride) + 1 : 0,
    );
    let ordinal = 0;
    editor.state.doc.forEach((node, _offset, index) => {
      if (node.type.name !== "heading") return;
      const text = node.textContent.trim();
      items.push({
        text: text || "（空标题）",
        level: Number(node.attrs.level ?? 1),
        page: domPages[ordinal] || blockPages[index] || totalPages,
        ordinal,
      });
      ordinal += 1;
    });
    return items;
  };

  const syncTocNumbers = (attempt = 0) => {
    if (!editor || editor.isDestroyed) return;
    const run = ++tocSyncRef.current;
    window.setTimeout(() => {
      if (run !== tocSyncRef.current || !editor || editor.isDestroyed) return;
      const result = paginate(editor, page, props.title);
      setPages(result.pages);
      const info = currentToc();
      if (!info.count) return;
      const next = makeTocItems(result.blockPages, result.pages);
      if (JSON.stringify(next) === JSON.stringify(info.items)) return;
      if (attempt >= 5) return;
      editor.commands.refreshToc(next);
      window.setTimeout(() => syncTocNumbers(attempt + 1), 90);
    }, attempt === 0 ? 90 : 0);
  };

  const handleToc = () => {
    if (!editor) return;
    const result = paginate(editor, page, props.title);
    const info = currentToc();
    const items = makeTocItems(result.blockPages, result.pages);
    if (items.length === 0) {
      showTocNotice("文档里还没有标题，先设几个标题再插目录。");
      return;
    }
    if (info.count > 0) {
      editor.commands.refreshToc(items);
      showTocNotice(`目录页码已更新 · ${items.length} 个标题`);
    } else {
      editor.commands.insertToc(items);
      showTocNotice(`已插入目录 · ${items.length} 个标题`);
    }
    syncTocNumbers();
  };

  const commentRanges = (id?: string) => {
    const ranges: { from: number; to: number; mark: { attrs: Record<string, unknown> } }[] = [];
    if (!editor) return ranges;
    editor.state.doc.descendants((node, pos) => {
      if (!node.isText) return;
      const mark = node.marks.find((item) => item.type.name === "comment" && (!id || item.attrs.commentId === id));
      if (mark) ranges.push({ from: pos, to: pos + node.nodeSize, mark: mark as unknown as { attrs: Record<string, unknown> } });
    });
    return ranges;
  };

  const updateCommentMarks = (id: string, resolved?: boolean, remove = false) => {
    if (!editor) return;
    const type = editor.schema.marks.comment;
    if (!type) return;
    const tr = editor.state.tr;
    let touched = false;
    editor.state.doc.descendants((node, pos) => {
      if (!node.isText) return;
      const mark = node.marks.find((item) => item.type.name === "comment" && item.attrs.commentId === id);
      if (!mark) return;
      tr.removeMark(pos, pos + node.nodeSize, type);
      if (!remove) tr.addMark(pos, pos + node.nodeSize, type.create({ ...mark.attrs, resolved: Boolean(resolved) }));
      touched = true;
    });
    if (touched) editor.view.dispatch(tr);
  };

  const addComment = (body: string) => {
    if (!editor) return false;
    const { from, to, empty } = editor.state.selection;
    if (empty) {
      showTocNotice("先选中一段文字，再写批注。");
      return false;
    }
    if (editor.isActive("comment")) {
      showTocNotice("这段文字已经有批注了，先在右侧处理旧批注。");
      return false;
    }
    const quote = editor.state.doc.textBetween(from, to, " ").trim();
    if (!quote) return false;
    const id = `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    editor.chain().focus().setMark("comment", { commentId: id, resolved: false }).run();
    props.onCommentsChange([
      { id, quote, body: body.trim(), resolved: false, createdAt: Date.now(), replies: [] },
      ...props.comments,
    ]);
    setActiveComment(id);
    setCommentOpen(true);
    setFindOpen(false);
    return true;
  };

  const selectComment = (id: string) => {
    if (!editor) return false;
    const ranges = commentRanges(id);
    if (ranges.length === 0) return false;
    const from = ranges[0].from;
    const to = ranges[ranges.length - 1].to;
    const selection = TextSelection.create(editor.state.doc, from, to);
    editor.view.dispatch(editor.state.tr.setSelection(selection));
    setActiveComment(id);
    setCommentOpen(true);
    setFindOpen(false);
    requestAnimationFrame(() => {
      const target = editor.view.dom.querySelector<HTMLElement>(`[data-comment-id="${CSS.escape(id)}"]`);
      target?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
    return true;
  };

  const commentMarks = () => {
    const seen = new Map<string, boolean>();
    if (!editor) return [];
    editor.state.doc.descendants((node) => {
      if (!node.isText) return;
      node.marks.forEach((mark) => {
        if (mark.type.name !== "comment" || !mark.attrs.commentId) return;
        seen.set(String(mark.attrs.commentId), Boolean(mark.attrs.resolved));
      });
    });
    return [...seen.entries()].map(([id, resolved]) => ({ id, resolved }));
  };

  const selectionText = () => {
    if (!editor) return "";
    const { from, to, empty } = editor.state.selection;
    return empty ? "" : editor.state.doc.textBetween(from, to, " ").trim();
  };

  const withReferenceChange = (run: () => boolean) => {
    const result = run();
    if (result) {
      props.onChange();
      setTick((value) => value + 1);
      requestAnimationFrame(() => {
        if (editor) setPages(paginate(editor, page, props.title).pages);
      });
    }
    return result;
  };

  // 分栏文档原样版式预览：内容/页面设置变化后重新排版生成 iframe 内容
  useEffect(() => {
    if (!multiColumn || !layoutPreview || !editor) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void buildExportHtml({ root: editor.view.dom, page, title: props.title })
        .then((html) => {
          if (!cancelled) setPreviewHtml(html);
        })
        .catch(() => {
          if (!cancelled) setLayoutPreview(false);
        });
    }, 320);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [editor, layoutPreview, multiColumn, page, words, chars, tick]);

  useEffect(() => {
    if (!multiColumn || !layoutPreview || !previewHtml) return;
    const frame = previewFrameRef.current;
    const doc = frame?.contentDocument;
    if (!frame || !doc) return;
    doc.open();
    doc.write(previewHtml);
    doc.close();
    const fit = () => {
      try {
        frame.style.height = `${doc.documentElement.scrollHeight}px`;
      } catch {
        /* iframe 已卸载 */
      }
    };
    fit();
    const timer = window.setTimeout(fit, 280);
    return () => window.clearTimeout(timer);
  }, [layoutPreview, multiColumn, previewHtml]);

  useImperativeHandle(ref, () => ({
    getJSON: () => (editor ? editor.getJSON() : initialDocument),
    getText: () => (editor ? editor.getText() : ""),
    getHtml: () => (editor ? editor.getHTML() : ""),
    focus: (at?: "end") => editor?.commands.focus(at ?? null),
    setText: (text: string) => {
      if (!editor) return;
      const content = text.split("\n").map((line) => ({
        type: "paragraph",
        content: line ? [{ type: "text", text: line }] : [],
      }));
      editor.commands.setContent({ type: "doc", content });
      requestAnimationFrame(() => {
        setPages(paginate(editor, page, props.title).pages);
      });
    },
    setDocument: (json: JSONContent) => {
      if (!editor) return;
      editor.commands.setContent(json);
      requestAnimationFrame(() => {
        setPages(paginate(editor, page, props.title).pages);
      });
    },
    selectParagraph: (index: number) => {
      if (!editor) return false;
      let from = 0;
      let to = 0;
      let found = false;
      editor.state.doc.forEach((node, offset, itemIndex) => {
        if (itemIndex !== index) return;
        found = true;
        from = offset + 1;
        to = Math.max(offset + 1, offset + node.nodeSize - 1);
      });
      if (!found) return false;
      editor.chain().focus().setTextSelection({ from, to }).run();
      return true;
    },
    selectImage: () => {
      if (!editor) return false;
      const positions: number[] = [];
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === "image") positions.push(pos);
      });
      if (!positions.length) return false;
      const current = editor.state.selection.from;
      const next = positions.find((pos) => pos > current) ?? positions[0];
      editor.chain().focus().setNodeSelection(next).run();
      return true;
    },
    selectBlocks: (start: number, end: number) => {
      if (!editor) return false;
      let from = 0;
      let to = 0;
      let found = false;
      editor.state.doc.forEach((node, offset, itemIndex) => {
        if (itemIndex < start || itemIndex > end) return;
        if (!found) from = offset + 1;
        to = Math.max(from, offset + node.nodeSize - 1);
        found = true;
      });
      if (!found) return false;
      editor.chain().focus().setTextSelection({ from, to }).run();
      return true;
    },
    insertToc: () => {
      handleToc();
      return currentToc().count > 0 ? "inserted" : "empty";
    },
    refreshToc: () => {
      syncTocNumbers();
      return currentToc().count > 0 ? "updated" : "none";
    },
    setHeadingText: (ordinal, text) => {
      if (!editor) return false;
      let target: any = null;
      let count = 0;
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name !== "heading") return;
        if (count === ordinal) target = { pos, node };
        count += 1;
      });
      if (!target) return false;
      const headingNode = editor.state.schema.nodes.heading.create(
        { level: target.node.attrs.level } as any,
        [editor.state.schema.text(text) as never],
      );
      editor.view.dispatch(editor.state.tr.replaceWith(target.pos, target.pos + target.node.nodeSize, headingNode));
      return true;
    },
    tocInfo: () => currentToc(),
    addComment,
    selectComment,
    commentMarks,
    searchHits: (query, options) => (editor ? findMatches(editor.state.doc, query, options) : []),
    selectionText,
    getPageHtml: async () => {
      if (!editor) return "";
      const result = paginate(editor, page, props.title);
      return buildExportHtml({ root: editor.view.dom, page, title: props.title, fallback: result });
    },
    addFootnote: (text: string) => withReferenceChange(() => (editor ? addFootnote(editor, text) : false)),
    footnotes: () => (editor ? listFootnotes(editor) : []),
    updateFootnote: (id: string, text: string) => withReferenceChange(() => (editor ? updateFootnote(editor, id, text) : false)),
    deleteFootnote: (id: string) => withReferenceChange(() => (editor ? deleteFootnote(editor, id) : false)),
    addCaption: (kind: "图" | "表", text: string) => withReferenceChange(() => (editor ? addCaption(editor, kind, text) : false)),
    captions: () => (editor ? listCaptions(editor) : []),
    insertCrossRef: (id: string) => withReferenceChange(() => (editor ? insertCrossRef(editor, id) : false)),
    renumberReferences: () => {
      if (!editor) return;
      renumberReferences(editor);
      props.onChange();
      setTick((value) => value + 1);
    },
    outline: () => ({ count: collectOutline().length, items: collectOutline(), active: activeOrdinal, paneOpen: outlineOpen }),
    outlineJump: (ordinal: number) => jumpToHeading(ordinal),
    outlineTogglePane: () => setOutlineOpen((open) => !open),
    revisions: () => (editor ? listRevisions(editor) : []),
    revisionSummary: () => revSummary(),
    revisionSetAuthor: (name: string) => props.onPageChange({ ...page, revisionAuthor: name.trim() }),
    revisionTrackInsert: (text: string) => (editor ? insertTrackedParagraph(editor, text, currentAuthor()) : false),
    revisionMarkIns: () => (editor ? markSelectionIns(editor, currentAuthor()) : false),
    revisionMarkDel: () => (editor ? markSelectionDel(editor, currentAuthor()) : false),
    revisionAccept: (id: string) => (editor ? acceptRevision(editor, id) : false),
    revisionReject: (id: string) => (editor ? rejectRevision(editor, id) : false),
    revisionAcceptAll: () => (editor ? acceptAllRevisions(editor) : false),
    revisionRejectAll: () => (editor ? rejectAllRevisions(editor) : false),
    revisionJump: (id: string) => (editor ? jumpRevision(editor, id) : false),
    revisionFormatChange: (patch) => (editor ? applyTrackedFormat(editor, currentAuthor(), patch) : false),
    revisionMarkPara: (kind) => (editor ? annotateParagraphMark(editor, kind, currentAuthor()) : false),
    applyStyle: (styleId) => {
      if (!editor) return false;
      const offset = topLevelOffset(editor, editor.state.selection.from);
      if (offset === null) return false;
      const node = editor.state.doc.nodeAt(offset);
      if (!node) return false;
      const attrs = { ...node.attrs, styleId };
      editor.view.dispatch(editor.state.tr.setNodeMarkup(offset, undefined, attrs));
      return true;
    },
    insertSection: (kind, pgNumStart) => {
      if (!editor) return false;
      const offset = topLevelOffset(editor, editor.state.selection.from);
      if (offset === null) return false;
      const node = editor.state.doc.nodeAt(offset);
      if (!node) return false;
      const sb: Record<string, unknown> = { type: kind };
      if (pgNumStart != null) sb.pgNumStart = pgNumStart;
      const attrs = { ...node.attrs, sectionBreak: sb };
      editor.view.dispatch(editor.state.tr.setNodeMarkup(offset, undefined, attrs));
      return true;
    },
  }));

  const repaginate = useCallback(() => {
    if (!editor || editor.isDestroyed) return;
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      const result = paginate(editor, page, props.title);
      setPages(result.pages);
      resolveActive();
    });
  }, [editor, page, props.title]);

  useEffect(() => {
    if (!editor) return;
    const stats = countText(editor.getText());
    setWords(stats.words);
    setChars(stats.chars);
    repaginate();
    let tocEditTimer: number | undefined;
    const onTransaction = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (!transaction.docChanged) return;
      const nextStats = countText(editor.getText());
      setWords(nextStats.words);
      setChars(nextStats.chars);
      props.onChange();
      repaginate();
      if (currentToc().count) {
        window.clearTimeout(tocEditTimer);
        tocEditTimer = window.setTimeout(() => syncTocNumbers(), 900);
      }
    };
    editor.on("transaction", onTransaction);
    const onUpdate = () => repaginate();
    editor.on("update", onUpdate);
    editor.on("selectionUpdate", onUpdate);
    const ready = document.fonts?.ready;
    if (ready) void ready.then(repaginate);
    if (focusEnd) {
      requestAnimationFrame(() => {
        editor.commands.focus("end");
      });
    }
    const scroll = scrollRef.current;
    let observer: ResizeObserver | null = null;
    if (scroll) {
      observer = new ResizeObserver(repaginate);
      observer.observe(scroll);
    }
    const tocTimer = window.setTimeout(() => {
      if (currentToc().count) syncTocNumbers();
    }, 500);
    return () => {
      editor.off("transaction", onTransaction);
      editor.off("update", onUpdate);
      editor.off("selectionUpdate", onUpdate);
      observer?.disconnect();
      window.clearTimeout(tocTimer);
      window.clearTimeout(tocEditTimer);
      cancelAnimationFrame(rafRef.current);
    };
  }, [editor, repaginate, focusEnd]);

  useEffect(() => {
    if (!editor) return;
    const storage = editor.storage.pennaRevisionTracking as { enabled: boolean; author: string } | undefined;
    if (!storage) return;
    storage.enabled = page.trackChanges !== false;
    storage.author = currentAuthor();
  }, [editor, page.trackChanges, page.revisionAuthor]);

  useEffect(() => {
    if (!styleOpen) return;
    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest(".style-dropdown")) setStyleOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setStyleOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [styleOpen]);

  useEffect(() => {
    if (!commentOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setCommentOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [commentOpen]);

  useEffect(() => {
    if (!findOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFindOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [findOpen]);

  useEffect(() => {
    if (!referenceOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setReferenceOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [referenceOpen]);

  useEffect(() => {
    if (!stylePanelOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setStylePanelOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [stylePanelOpen]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      if (event.key.toLowerCase() === "s") {
        event.preventDefault();
        props.onSave();
      }
      if (event.key.toLowerCase() === "o") {
        event.preventDefault();
        props.onOpen();
      }
      if (event.key.toLowerCase() === "p") {
        event.preventDefault();
        props.onPrint();
      }
      if (event.key.toLowerCase() === "f" || event.key.toLowerCase() === "h") {
        event.preventDefault();
        setFindOpen(true);
        setCommentOpen(false);
        setPageOpen(false);
        setReferenceOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props]);

  const headingLevel = editor
    ? [1, 2, 3, 4, 5, 6].find((level) => editor.isActive("heading", { level })) ??
      (editor.isActive("blockquote") ? -1 : editor.isActive("codeBlock") ? -2 : 0)
    : 0;
  const activeStyle = currentBlockStyle(editor);
  const styleLabel = activeStyle?.name ?? STYLE_OPTIONS.find((option) => option.level === headingLevel)?.label ?? "正文";
  const usedStyles = editor ? collectDocumentStyles(editor.state.doc) : [];
  const customStyles = mergeStyleBook(styleBook, usedStyles);
  const styleCounts: Record<string, number> = {};
  if (editor) {
    editor.state.doc.descendants((node) => {
      if (node.type.name !== "paragraph" && node.type.name !== "heading") return;
      const style = node.attrs.customStyle as BlockStyle | null;
      if (style?.id) styleCounts[style.id] = (styleCounts[style.id] ?? 0) + 1;
    });
  }
  const stride = metrics.pageHeight + PAGE_GAP_PX;
  const canvasHeight = pages * stride - PAGE_GAP_PX + 64;

  const persistStyleBook = (next: BlockStyle[]) => {
    setStyleBook(next);
    saveStyleBook(next);
  };

  const changeStyle = (level: number) => {
    if (!editor) return;
    if (level === 0) editor.chain().focus().setParagraph().run();
    else if (level === -1) editor.chain().focus().setBlockquote().run();
    else if (level === -2) editor.chain().focus().setCodeBlock().run();
    else editor.chain().focus().setHeading({ level: level as 1 | 2 | 3 | 4 | 5 | 6 }).run();
    if (level >= 0) applyBlockStyle(editor, null);
    setActiveStyleId(null);
    setStyleOpen(false);
  };

  const saveStyle = (style: BlockStyle) => {
    const existing = styleBook.findIndex((item) => item.id === style.id);
    const next = existing >= 0 ? styleBook.map((item) => (item.id === style.id ? style : item)) : [...styleBook, style];
    persistStyleBook(next.slice(0, 24));
    if (existing < 0) setActiveStyleId(style.id);
  };

  const applyStyle = (style: BlockStyle) => {
    if (!editor) return;
    applyBlockStyle(editor, style);
    setActiveStyleId(style.id);
    setStyleOpen(false);
  };

  const applyBuiltinStyle = (styleId: string) => {
    if (!editor) return;
    const offset = topLevelOffset(editor, editor.state.selection.from);
    if (offset === null) return;
    const node = editor.state.doc.nodeAt(offset);
    if (!node) return;
    editor.view.dispatch(editor.state.tr.setNodeMarkup(offset, undefined, { ...node.attrs, styleId }));
  };

  const insertSectionAt = (kind: "nextPage" | "continuous") => {
    if (!editor) return;
    const offset = topLevelOffset(editor, editor.state.selection.from);
    if (offset === null) return;
    const node = editor.state.doc.nodeAt(offset);
    if (!node) return;
    editor.view.dispatch(editor.state.tr.setNodeMarkup(offset, undefined, { ...node.attrs, sectionBreak: { type: kind } }));
  };

  const editStyle = (style: BlockStyle) => {
    if (!editor) return;
    updateStyledBlocks(editor, style);
  };

  const deleteStyle = (id: string) => {
    persistStyleBook(styleBook.filter((item) => item.id !== id));
    if (editor) removeStyledBlocks(editor, id);
    if (activeStyleId === id) setActiveStyleId(null);
  };

  const pickImage = async (file: File | undefined) => {
    if (!file || !editor) return;
    setImageBusy(true);
    try {
      const payload = await imageFileToDataUrl(file);
      const maxWidth = Math.max(120, editor.view.dom.clientWidth - 2);
      const scale = Math.min(1, maxWidth / payload.width);
      editor
        .chain()
        .focus()
        .insertContent({
          type: "image",
          attrs: {
            src: payload.src,
            alt: file.name.replace(/\.(png|jpe?g|webp|gif)$/i, ""),
            width: Math.round(payload.width * scale),
            height: Math.round(payload.height * scale),
            align: "center",
          },
        })
        .run();
    } finally {
      setImageBusy(false);
    }
  };

  const footerText = (index: number) => {
    const mode = page.footerMode ?? "both";
    if (mode === "none") return "";
    const template = mode === "page" ? "{page}" : page.footer || "第 {page} 页 / 共 {pages} 页";
    const text = template.replace(/\{page\}/g, String(index + 1)).replace(/\{pages\}/g, String(pages));
    // 导入的真实文件常带纯文字页脚（如名言），没有页码域时即便关了页码也要照原样显示。
    if (!/\{page\}/.test(template) && template.trim() !== "") return text;
    return page.showPageNumber === false ? "" : text;
  };

  const handleScroll = () => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    const page = Math.floor((scroll.scrollTop + metrics.pageHeight / 3) / stride) + 1;
    setCurrentPage(Math.min(pages, Math.max(1, page)));
    resolveActive();
  };

  void tick;
  const selectedText = selectionText();
  const openComments = props.comments.filter((item) => !item.resolved).length;
  const footnoteItems = editor ? listFootnotes(editor) : [];
  const captionItems = editor ? listCaptions(editor) : [];

  const footerAlign = page.pageNumberAlign === "left" ? "flex-start" : page.pageNumberAlign === "right" ? "flex-end" : "center";
  const outlineItems = collectOutline();
  const headerForPage = (index: number) => {
    if (page.headerFirst && index === 0) return page.firstHeader || page.header || "";
    if (page.evenOdd && index % 2 === 1) return page.evenHeader || page.header || "";
    return page.header || "";
  };
  const applyPaperSize = (name: string) => {
    const preset = PAPER_PRESETS.find((item) => item.name === name);
    if (!preset) return;
    props.onPageChange({ ...page, paper: name, widthMm: preset.widthMm, heightMm: preset.heightMm });
  };

  const applyMargins = (kind: "normal" | "narrow" | "wide") => {
    const values = kind === "narrow" ? [12, 12, 15, 15] : kind === "wide" ? [30, 30, 32, 32] : [20, 20, 25, 25];
    props.onPageChange({
      ...page,
      marginTopMm: values[0],
      marginBottomMm: values[1],
      marginLeftMm: values[2],
      marginRightMm: values[3],
    });
  };

  const flipOrientation = () => {
    props.onPageChange({ ...page, paper: "自定义", widthMm: page.heightMm, heightMm: page.widthMm });
  };

  const goPage = (target: number) => {
    const total = pages;
    const next = Math.max(1, Math.min(total, target));
    const cards = scrollRef.current?.querySelectorAll<HTMLElement>(".page-card");
    const card = cards?.[next - 1];
    if (scrollRef.current && card) {
      const top = card.getBoundingClientRect().top - scrollRef.current.getBoundingClientRect().top + scrollRef.current.scrollTop - 26;
      scrollRef.current.scrollTo({ top, behavior: "smooth" });
      setCurrentPage(next);
    }
  };

  const openReferences = () => {
    setReferenceOpen(true);
    setCommentOpen(false);
    setPageOpen(false);
    setFindOpen(false);
  };

  const openCommentsPanel = () => {
    setCommentOpen(true);
    setPageOpen(false);
    setFindOpen(false);
    setReferenceOpen(false);
  };

  const openFinder = () => {
    setFindOpen(true);
    setCommentOpen(false);
    setPageOpen(false);
    setReferenceOpen(false);
  };

  const headerTop = Math.max(14, metrics.marginY - 28);
  const footerTop = metrics.pageHeight - Math.max(22, metrics.marginBottom - 10);
  const horizontalTicks = Array.from({ length: Math.floor(page.widthMm / 10) + 1 }, (_, index) => index * 10);
  const verticalTicks = Array.from({ length: Math.floor(page.heightMm / 10) + 1 }, (_, index) => index * 10);

  const documentStats = () => {
    if (!editor) return null;
    let images = 0;
    let tables = 0;
    let paragraphs = 0;
    let headings = 0;
    editor.state.doc.descendants((node) => {
      if (node.type.name === "image") images += 1;
      if (node.type.name === "table") tables += 1;
      if (node.type.name === "paragraph") paragraphs += 1;
      if (node.type.name.startsWith("heading")) headings += 1;
    });
    const text = editor.state.doc.textBetween(0, editor.state.doc.content.size, "\n", "\n");
    const counted = countText(text);
    const selection = editor.state.selection;
    const selected = selection.empty
      ? 0
      : editor.state.doc.textBetween(selection.from, selection.to, " ", " ").replace(/\s/g, "").length;
    return {
      words: counted.words,
      chars: counted.chars,
      charsWithSpaces: text.length,
      paragraphs,
      headings,
      images,
      tables,
      selected,
      pages,
      reading: counted.words < 150 ? "不到 1 分钟" : `约 ${Math.ceil(counted.words / 300)} 分钟`,
    };
  };

  const stats = statsOpen ? documentStats() : null;

  return (
    <div className={`doc-shell${referenceOpen ? " reference-open" : ""}`} data-phase="editor">
      <header className="doc-header">
        <div className="doc-bar">
        <div className="doc-left">
          <button className="icon-btn back" onClick={props.onBack} title="返回欢迎页">
            <Icon name="arrow-left" />
          </button>
          <div className="doc-brand"><PennaMark plain size={20} /></div>
          <div className="doc-title">
            <strong>{title}</strong>
            <span className={`doc-state ${dirty ? "dirty" : ""} ${saveState === "error" ? "error" : ""}`}>
              {saveState === "saving"
                ? "正在保存…"
                : saveState === "error"
                  ? "保存失败"
                  : dirty
                    ? "未保存"
                    : savedAt
                      ? "已保存"
                      : "尚未保存"}
            </span>
          </div>
        </div>

        <div className="doc-tools">
          <button
            className="icon-btn"
            title="撤销 Ctrl+Z"
            onClick={() => editor?.chain().focus().undo().run()}
            disabled={!editor?.can().undo()}
          >
            <Icon name="undo" />
          </button>
          <button
            className="icon-btn"
            title="重做 Ctrl+Y"
            onClick={() => editor?.chain().focus().redo().run()}
            disabled={!editor?.can().redo()}
          >
            <Icon name="redo" />
          </button>
          <span className="tool-sep" />
          <div className="style-dropdown">
            <button className={`style-trigger ${styleOpen ? "open" : ""}`} onClick={() => setStyleOpen((open) => !open)}>
              <span>{styleLabel}</span>
              <Icon name="chevron" size={16} />
            </button>
            {styleOpen ? (
              <div className="style-menu" role="menu">
                {STYLE_OPTIONS.map((option) => {
                  const active = !activeStyle && option.level === headingLevel;
                  return (
                    <button
                      key={option.label}
                      className={`style-item level-${option.level} ${active ? "active" : ""}`}
                      onClick={() => changeStyle(option.level)}
                    >
                      <span className="style-preview">{option.label}</span>
                      <span className="style-detail">{option.detail}</span>
                      {active ? <Icon name="check" size={16} /> : null}
                    </button>
                  );
                })}
                {customStyles.length ? (
                  <>
                    <div className="style-menu-section">自定义样式</div>
                    <div className="style-menu-custom">
                      {customStyles.map((style) => (
                        <button
                          key={style.id}
                          className={`style-item custom-style-item ${activeStyle?.id === style.id ? "active" : ""}`}
                          onClick={() => applyStyle(style)}
                        >
                          <span className="style-swatch" style={{ background: style.color }} />
                          <span className="style-preview" style={{ fontFamily: style.fontFamily, fontWeight: style.bold ? 600 : 400, fontSize: `${Math.min(15, style.fontSize)}px` }}>
                            {style.name}
                          </span>
                          <span className="style-detail">{styleDetail(style)}</span>
                          {activeStyle?.id === style.id ? <Icon name="check" size={16} /> : null}
                        </button>
                      ))}
                    </div>
                  </>
                ) : null}
                <div className="style-menu-foot">
                  <span>{customStyles.length} 个自定义样式</span>
                  <button
                    onClick={() => {
                      setActiveStyleId(activeStyle?.id ?? customStyles[0]?.id ?? null);
                      setStyleOpen(false);
                      setStylePanelOpen(true);
                    }}
                  >
                    管理样式…
                  </button>
                </div>
              </div>
            ) : null}
          </div>
          <span className="tool-sep" />
          <button
            className={`icon-btn${findOpen ? " active" : ""}`}
            onClick={() => {
              setFindOpen((open) => !open);
              setCommentOpen(false);
              setPageOpen(false);
              setReferenceOpen(false);
            }}
            title="查找替换 Ctrl+F"
          >
            <Icon name="search" />
          </button>
        </div>

        <div className="doc-right">
          <button
            className="icon-btn theme-toggle"
            onClick={props.onToggleTheme}
            title={props.dark ? "切换到浅色" : "切换到深色"}
          >
            <Icon name={props.dark ? "sun" : "moon"} />
          </button>
          <span className="word-chip">{words} 字</span>
          <button className={`icon-btn${ribbonTab === "导出" ? " active" : ""}`} onClick={() => setRibbonTab("导出")} title="导出与打印">
            <Icon name="file" />
          </button>
          <button className="icon-btn" onClick={props.onOpen} title="打开文档 Ctrl+O">
            <Icon name="folder" />
          </button>
          <button className={`save-btn ${saveState === "saving" ? "saving" : ""}`} onClick={props.onSave} disabled={saveState === "saving"}>
            <Icon name="save" size={18} />
            <span>保存</span>
          </button>
        </div>
        </div>

        <nav className="doc-tabs" role="tablist" aria-label="功能区页签">
          {RIBBON_TABS.map((tab) => (
            <button
              key={tab}
              role="tab"
              aria-selected={ribbonTab === tab}
              className={ribbonTab === tab ? "active" : ""}
              onClick={() => setRibbonTab(tab)}
            >
              {tab}
            </button>
          ))}
        </nav>

        <div className={`doc-ribbon${ribbonTab === "开始" ? " is-home" : ""}`}>
          {ribbonTab === "开始" ? (
            <div className="home-ribbon">
              <FormatBar editor={editor} revision={tick} onImage={() => fileRef.current?.click()} track={page.trackChanges !== false} onTrackFormat={(patch) => editor && applyTrackedFormat(editor, currentAuthor(), patch)} />
              <RibbonGroup label="特效">
                <RibbonChoice label="轮廓" onClick={() => editor?.chain().focus().toggleMark("textFx", { outline: true }).run()} />
                <RibbonChoice label="阴影" onClick={() => editor?.chain().focus().toggleMark("textFx", { shadow: true }).run()} />
                <RibbonChoice label="发光" onClick={() => editor?.chain().focus().toggleMark("textFx", { glow: true }).run()} />
                <RibbonChoice label="清除效果" onClick={() => editor?.chain().focus().unsetMark("textFx").run()} />
              </RibbonGroup>
              <RibbonGroup label="段落">
                <RibbonButton icon={<Icon name="list" />} label="项目符号" onClick={() => editor?.chain().focus().toggleBulletList().run()} />
                <RibbonButton icon={<Icon name="ordered" />} label="编号" onClick={() => editor?.chain().focus().toggleOrderedList().run()} />
                <div className="rb-stack horizontal">
                  <select
                    className="rb-select"
                    aria-label="项目符号库"
                    value={String(editor?.getAttributes("bulletList").bulletChar ?? "•")}
                    onChange={(event) => editor?.chain().focus().updateAttributes("bulletList", { bulletChar: event.target.value }).run()}
                  >
                    <option value="•">• 圆点</option>
                    <option value="◦">◦ 空心</option>
                    <option value="▪">▪ 方块</option>
                    <option value="✓">✓ 对勾</option>
                    <option value="—">— 短横</option>
                  </select>
                  <select
                    className="rb-select"
                    aria-label="编号库"
                    value={String(editor?.getAttributes("orderedList").numFormat ?? "decimal")}
                    onChange={(event) => editor?.chain().focus().updateAttributes("orderedList", { numFormat: event.target.value }).run()}
                  >
                    <option value="decimal">1. 数字</option>
                    <option value="lower-alpha">a. 小写字母</option>
                    <option value="upper-roman">I. 罗马</option>
                    <option value="cjk">一、中文</option>
                  </select>
                </div>
                <RibbonButton icon={<Icon name="quote" />} label="引用" onClick={() => editor?.chain().focus().toggleBlockquote().run()} />
                <span className="para-slot">
                <RibbonChoice label="段落…" onClick={() => setParaOpen((open) => !open)} />
                {paraOpen ? (
                  <div className="para-pop" role="dialog" aria-label="段落设置">
                    <div className="para-pop-row">
                      <label className="rb-range-label">
                        行距
                        <select className="rb-select" aria-label="行距" value={String(paraAttrs.lineHeight || "")} onChange={(event) => applyPara({ lineHeight: Number(event.target.value) || 0 })}>
                          <option value="">默认</option>
                          <option value="1">1.0</option>
                          <option value="1.15">1.15</option>
                          <option value="1.5">1.5</option>
                          <option value="2">2.0</option>
                          <option value="2.5">2.5</option>
                          <option value="3">3.0</option>
                        </select>
                      </label>
                      <select className="rb-select" aria-label="段落边框" value={paraAttrs.paraBorder} onChange={(event) => applyPara({ paraBorder: event.target.value })}>
                        <option value="none">无边框</option>
                        <option value="single">方框</option>
                        <option value="double">双线框</option>
                        <option value="dashed">虚线框</option>
                      </select>
                    </div>
                    <div className="para-pop-row">
                      <span className="para-pop-label">底纹</span>
                      <input className="rb-color" type="color" title="段落底纹" aria-label="段落底纹" value={paraAttrs.paraShading || "#fff3bf"} onChange={(event) => applyPara({ paraShading: event.target.value })} />
                      <RibbonChoice label="无底纹" onClick={() => applyPara({ paraShading: "" })} />
                      <span className="para-pop-label">边框色</span>
                      <input className="rb-color" type="color" title="边框颜色" aria-label="边框颜色" value={paraAttrs.paraBorderColor} onChange={(event) => applyPara({ paraBorderColor: event.target.value })} />
                    </div>
                    <div className="para-pop-row">
                      <RibbonChoice label="减缩进" onClick={() => applyPara({ paraIndent: Math.max(0, paraAttrs.paraIndent - 1) })} />
                      <RibbonChoice label="加缩进" onClick={() => applyPara({ paraIndent: Math.min(8, paraAttrs.paraIndent + 1) })} />
                      <RibbonChoice label="升序 A→Z" onClick={() => sortParagraphs(true)} />
                      <RibbonChoice label="降序 Z→A" onClick={() => sortParagraphs(false)} />
                    </div>
                  </div>
                ) : null}
                </span>
              </RibbonGroup>
              <RibbonGroup label="样式">
                {STYLE_OPTIONS.slice(0, 3).map((style) => (
                  <RibbonChoice key={style.label} label={style.label} onClick={() => changeStyle(style.level)} />
                ))}
                <RibbonChoice label="引用" onClick={() => applyBuiltinStyle("Quote")} />
                <RibbonChoice label="列表段落" onClick={() => applyBuiltinStyle("ListParagraph")} />
              </RibbonGroup>
              <RibbonGroup label="文档部件">
                <RibbonButton icon={<Icon name="toc" />} label="目录" onClick={handleToc} />
              </RibbonGroup>
              <RibbonGroup label="审阅">
                <RibbonButton icon={<Icon name="comment" />} label="批注" onClick={openCommentsPanel} active={commentOpen} />
                <RibbonButton icon={<Icon name="search" />} label="查找替换" onClick={openFinder} active={findOpen} />
              </RibbonGroup>
            </div>
          ) : null}

          {ribbonTab === "插入" ? (
            <>
              <RibbonGroup label="页面元素">
                <RibbonButton icon={<Icon name="toc" />} label="目录" onClick={handleToc} />
                <RibbonButton icon={<Icon name="image" />} label="图片" onClick={() => fileRef.current?.click()} />
                <RibbonButton
                  icon={<Icon name="image" />}
                  label="选图"
                  onClick={() => {
                    if (!editor) return;
                    const positions: number[] = [];
                    editor.state.doc.descendants((node, pos) => {
                      if (node.type.name === "image") positions.push(pos);
                    });
                    if (!positions.length) return;
                    const current = editor.state.selection.from;
                    const next = positions.find((pos) => pos > current) ?? positions[0];
                    editor.chain().focus().setNodeSelection(next).run();
                  }}
                />
                <RibbonButton icon={<Icon name="table" />} label="表格" onClick={() => editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} />
                <span className="para-slot">
                  <RibbonButton icon={<Icon name="table" />} label="表格工具" onClick={() => setTableOpen((open) => !open)} active={tableOpen} />
                  {tableOpen ? (
                    <div className="para-pop table-pop" role="dialog" aria-label="表格工具">
                      <div className="para-pop-row">
                        <span className="para-pop-label">行</span>
                        <RibbonChoice label="上方插入" onClick={() => editor?.chain().focus().addRowBefore().run()} />
                        <RibbonChoice label="下方插入" onClick={() => editor?.chain().focus().addRowAfter().run()} />
                        <RibbonChoice label="删除行" onClick={() => editor?.chain().focus().deleteRow().run()} />
                      </div>
                      <div className="para-pop-row">
                        <span className="para-pop-label">列</span>
                        <RibbonChoice label="左侧插入" onClick={() => editor?.chain().focus().addColumnBefore().run()} />
                        <RibbonChoice label="右侧插入" onClick={() => editor?.chain().focus().addColumnAfter().run()} />
                        <RibbonChoice label="删除列" onClick={() => editor?.chain().focus().deleteColumn().run()} />
                      </div>
                      <div className="para-pop-row">
                        <span className="para-pop-label">单元格</span>
                        <RibbonChoice label="合并" onClick={() => editor?.chain().focus().mergeCells().run()} />
                        <RibbonChoice label="拆分" onClick={() => editor?.chain().focus().splitCell().run()} />
                        <RibbonChoice label="表头行" active={!!editor?.isActive("tableHeader")} onClick={() => editor?.chain().focus().toggleHeaderRow().run()} />
                      </div>
                      <div className="para-pop-row">
                        <RibbonChoice label="删除整表" onClick={() => editor?.chain().focus().deleteTable().run()} />
                        <RibbonChoice label="关闭" onClick={() => setTableOpen(false)} />
                      </div>
                    </div>
                  ) : null}
                </span>
              </RibbonGroup>
              <RibbonGroup label="引用">
                <RibbonButton icon={<Icon name="footnote" />} label="脚注" onClick={openReferences} />
                <RibbonButton icon={<Icon name="caption" />} label="题注" onClick={openReferences} />
                <RibbonButton icon={<Icon name="link" />} label="交叉引用" onClick={openReferences} />
              </RibbonGroup>
              <RibbonGroup label="编辑">
                <RibbonButton icon={<Icon name="search" />} label="查找替换" onClick={openFinder} active={findOpen} />
                <span className="para-slot">
                  <RibbonButton
                    icon={<Icon name="link" />}
                    label="超链接"
                    active={!!editor?.isActive("link")}
                    onClick={() => {
                      setLinkUrl(editor?.getAttributes("link").href || "https://");
                      setLinkOpen((open) => !open);
                    }}
                  />
                  {linkOpen ? (
                    <div className="para-pop link-pop" role="dialog" aria-label="插入链接">
                      <input
                        className="rb-text-input"
                        style={{ width: "100%" }}
                        value={linkUrl}
                        placeholder="https:// 或 #书签名"
                        aria-label="链接地址"
                        onChange={(event) => setLinkUrl(event.target.value)}
                      />
                      <div className="para-pop-row">
                        <RibbonChoice
                          label="应用"
                          onClick={() => {
                            const url = linkUrl.trim();
                            if (!url) return;
                            editor?.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
                            setLinkOpen(false);
                          }}
                        />
                        <RibbonChoice label="取消链接" onClick={() => editor?.chain().focus().unsetLink().run()} />
                        <RibbonChoice label="关闭" onClick={() => setLinkOpen(false)} />
                      </div>
                    </div>
                  ) : null}
                </span>
              </RibbonGroup>
            </>
          ) : null}

          {ribbonTab === "设计" ? (
            <>
              <RibbonGroup label="水印">
                <div className="rb-stack horizontal">
                  <input
                    className="rb-text-input"
                    value={page.watermark}
                    placeholder="水印文字"
                    aria-label="水印文字"
                    onChange={(event) => props.onPageChange({ ...page, watermark: event.target.value })}
                  />
                  {["机密", "草稿", "内部资料"].map((text) => (
                    <RibbonChoice key={text} label={text} active={page.watermark === text} onClick={() => props.onPageChange({ ...page, watermark: text })} />
                  ))}
                  <RibbonChoice label="清除" onClick={() => props.onPageChange({ ...page, watermark: "" })} />
                </div>
                <div className="rb-stack horizontal">
                  <input
                    className="rb-color"
                    type="color"
                    value={page.watermarkColor || "#c0c0c0"}
                    aria-label="水印颜色"
                    onChange={(event) => props.onPageChange({ ...page, watermarkColor: event.target.value })}
                  />
                  <label className="rb-range-label">
                    透明度
                    <input
                      type="range"
                      min={10}
                      max={90}
                      value={page.watermarkOpacity ?? 50}
                      onChange={(event) => props.onPageChange({ ...page, watermarkOpacity: Number(event.target.value) })}
                    />
                    <b>{page.watermarkOpacity ?? 50}%</b>
                  </label>
                  <RibbonChoice label="平铺" active={page.watermarkTiled} onClick={() => props.onPageChange({ ...page, watermarkTiled: !page.watermarkTiled })} />
                </div>
              </RibbonGroup>
              <RibbonGroup label="页面边框">
                <div className="rb-stack horizontal">
                  {(["none", "box", "shadow", "double"] as const).map((kind) => (
                    <RibbonChoice
                      key={kind}
                      label={{ none: "无", box: "方框", shadow: "阴影", double: "双线" }[kind]}
                      active={page.pageBorder === kind}
                      onClick={() => props.onPageChange({ ...page, pageBorder: kind })}
                    />
                  ))}
                </div>
                <div className="rb-stack horizontal">
                  <label className="rb-range-label">
                    粗细
                    <input
                      type="number"
                      min={0.5}
                      max={6}
                      step={0.5}
                      value={page.pageBorderWidth ?? 1}
                      onChange={(event) => props.onPageChange({ ...page, pageBorderWidth: Number(event.target.value) || 1 })}
                    />
                    pt
                  </label>
                  <input
                    className="rb-color"
                    type="color"
                    value={page.pageBorderColor || "#808080"}
                    aria-label="边框颜色"
                    onChange={(event) => props.onPageChange({ ...page, pageBorderColor: event.target.value })}
                  />
                </div>
              </RibbonGroup>
              <RibbonGroup label="页面颜色">
                <div className="rb-stack horizontal">
                  <input
                    className="rb-color"
                    type="color"
                    value={page.pageColor || "#ffffff"}
                    aria-label="页面颜色"
                    onChange={(event) => props.onPageChange({ ...page, pageColor: event.target.value })}
                  />
                  <RibbonChoice label="无颜色" onClick={() => props.onPageChange({ ...page, pageColor: "" })} />
                </div>
              </RibbonGroup>
              <RibbonGroup label="主题">
                <div className="rb-stack horizontal">
                  {[
                    { id: "classic", label: "经典" },
                    { id: "modern", label: "现代" },
                    { id: "warm", label: "暖纸" },
                    { id: "mono", label: "素墨" },
                  ].map((theme) => (
                    <RibbonChoice
                      key={theme.id}
                      label={theme.label}
                      active={page.theme === theme.id}
                      onClick={() => {
                        const preset: Record<string, { color: string; border: string }> = {
                          classic: { color: "#f7f4ee", border: "#9a8f80" },
                          modern: { color: "#f4f7fb", border: "#7a8fa6" },
                          warm: { color: "#fbf3e4", border: "#c49a6c" },
                          mono: { color: "#f4f4f4", border: "#8a8a8a" },
                        };
                        props.onPageChange({ ...page, theme: theme.id, pageColor: preset[theme.id].color, pageBorderColor: preset[theme.id].border, pageBorder: page.pageBorder === "none" ? "box" : page.pageBorder });
                        setDesignNotice(`已应用${theme.label}主题`);
                        window.setTimeout(() => setDesignNotice(""), 1800);
                      }}
                    />
                  ))}
                </div>
              </RibbonGroup>
              {designNotice ? <div className="rb-note">{designNotice}</div> : null}
            </>
          ) : null}

          {ribbonTab === "邮件" ? (
            <>
              <RibbonGroup label="邮件合并">
                <RibbonButton icon={<Icon name="folder" />} label="选择收件人" onClick={() => setMailOpen(true)} active={mailOpen} />
                <RibbonButton icon={<Icon name="toc" />} label="插入合并域" onClick={() => setMailOpen(true)} />
                <RibbonButton icon={<Icon name="search" />} label="预览结果" onClick={() => setMailOpen(true)} />
                <RibbonButton icon={<Icon name="file" />} label="完成并合并" onClick={() => setMailOpen(true)} />
              </RibbonGroup>
              <RibbonGroup label="合并说明">
                <div className="rb-stats wide">
                  <span>CSV 收件人</span>
                  <span>«字段» 占位</span>
                  <span>逐行导出 docx</span>
                </div>
              </RibbonGroup>
            </>
          ) : null}

          {ribbonTab === "布局" ? (
            <>
              <RibbonGroup label="纸张">
                {PAPER_PRESETS.map((preset) => (
                  <RibbonChoice key={preset.name} label={preset.name} onClick={() => applyPaperSize(preset.name)} active={page.paper === preset.name} />
                ))}
              </RibbonGroup>
              <RibbonGroup label="方向">
                <RibbonChoice label="纵向" onClick={() => { if (page.widthMm > page.heightMm) flipOrientation(); }} active={page.widthMm <= page.heightMm} />
                <RibbonChoice label="横向" onClick={() => { if (page.widthMm < page.heightMm) flipOrientation(); }} active={page.widthMm > page.heightMm} />
              </RibbonGroup>
              <RibbonGroup label="页边距">
                <RibbonChoice label="常规" onClick={() => applyMargins("normal")} active={page.marginTopMm === 20 && page.marginLeftMm === 25} />
                <RibbonChoice label="窄" onClick={() => applyMargins("narrow")} active={page.marginTopMm === 12 && page.marginLeftMm === 15} />
                <RibbonChoice label="宽" onClick={() => applyMargins("wide")} active={page.marginTopMm === 30 && page.marginLeftMm === 32} />
              </RibbonGroup>
              <RibbonGroup label="页面元素">
                <RibbonButton icon={<Icon name="page" />} label="页面设置" onClick={() => setPageOpen(true)} active={pageOpen} />
                <RibbonButton icon={<Icon name="toc" />} label="页眉页脚" onClick={() => setPageOpen(true)} active={pageOpen} />
                <RibbonButton icon={<Icon name="pen" />} label="标尺" onClick={() => props.onPageChange({ ...page, showRuler: !page.showRuler })} active={page.showRuler !== false} />
                <RibbonButton icon={<Icon name="file" />} label="页码" onClick={() => props.onPageChange({ ...page, footerMode: page.footerMode === "none" ? "both" : "none", showPageNumber: page.footerMode !== "none" })} active={page.footerMode !== "none"} />
              </RibbonGroup>
              <RibbonGroup label="分节">
                <RibbonButton icon={<Icon name="page" />} label="下一页分节" onClick={() => insertSectionAt("nextPage")} />
                <RibbonButton icon={<Icon name="file" />} label="连续分节" onClick={() => insertSectionAt("continuous")} />
              </RibbonGroup>
            </>
          ) : null}

          {ribbonTab === "引用" ? (
            <>
              <RibbonGroup label="目录">
                <RibbonButton icon={<Icon name="toc" />} label="插入目录" onClick={handleToc} disabled={outlineItems.length === 0} />
                <RibbonButton icon={<Icon name="toc" />} label="更新目录" onClick={handleToc} disabled={outlineItems.length === 0} />
              </RibbonGroup>
              <RibbonGroup label="注释">
                <RibbonButton icon={<Icon name="footnote" />} label="脚注与题注" onClick={openReferences} active={referenceOpen} />
                <RibbonButton icon={<Icon name="link" />} label="交叉引用" onClick={openReferences} />
                <RibbonButton icon={<Icon name="comment" />} label="批注" onClick={openCommentsPanel} active={commentOpen} />
              </RibbonGroup>
              <RibbonGroup label="样式">
                <RibbonButton icon={<Icon name="pen" />} label="样式管理" onClick={() => setStylePanelOpen(true)} active={stylePanelOpen} />
              </RibbonGroup>
            </>
          ) : null}

          {ribbonTab === "审阅" ? (
            <>
              <RibbonGroup label="校对">
                <RibbonButton icon={<Icon name="search" />} label="查找替换" onClick={openFinder} active={findOpen} />
                <RibbonButton icon={<Icon name="pen" />} label="转繁体" onClick={() => handleChineseConvert("tw")} />
                <RibbonButton icon={<Icon name="pen" />} label="转简体" onClick={() => handleChineseConvert("cn")} />
              </RibbonGroup>
              <RibbonGroup label="批注">
                <RibbonButton icon={<Icon name="comment" />} label="批注面板" onClick={openCommentsPanel} active={commentOpen} />
                <div className="rb-stats">
                  <span>未解决 <b>{openComments}</b></span>
                  <span>已解决 <b>{props.comments.length - openComments}</b></span>
                </div>
              </RibbonGroup>
              <RibbonGroup label="修订">
                <RibbonButton icon={<Icon name="pen" />} label="修订开关" onClick={() => props.onPageChange({ ...page, trackChanges: !page.trackChanges })} active={page.trackChanges !== false} />
                <RibbonButton icon={<Icon name="comment" />} label="修订列表" onClick={() => setRevisionOpen((open) => !open)} active={revisionOpen} />
                <div className="rb-stats">
                  <span>插入 <b>{revSummary().insertions}</b></span>
                  <span>删除 <b>{revSummary().deletions}</b></span>
                </div>
              </RibbonGroup>
              <RibbonGroup label="文档统计">
                <div className="rb-stats wide">
                  <span>页 <b>{pages}</b></span>
                  <span>字 <b>{words}</b></span>
                  <span>字符 <b>{chars}</b></span>
                  <span>批注 <b>{props.comments.length}</b></span>
                </div>
              </RibbonGroup>
            </>
          ) : null}

          {ribbonTab === "视图" ? (
            <>
              <RibbonGroup label="页面导航">
                <div className="rb-nav">
                  <RibbonChoice label="首页" onClick={() => goPage(1)} disabled={currentPage <= 1} />
                  <RibbonChoice label="上一页" onClick={() => goPage(currentPage - 1)} disabled={currentPage <= 1} />
                  <RibbonChoice label="下一页" onClick={() => goPage(currentPage + 1)} disabled={currentPage >= pages} />
                  <RibbonChoice label="末页" onClick={() => goPage(pages)} disabled={currentPage >= pages} />
                </div>
              </RibbonGroup>
              <RibbonGroup label="显示">
                <RibbonChoice label="导航窗格" active={outlineOpen} onClick={() => setOutlineOpen((open) => !open)} />
                {multiColumn ? (
                  <RibbonChoice label={layoutPreview ? "编辑视图" : "原样版式"} active={layoutPreview} onClick={() => setLayoutPreview((open) => !open)} />
                ) : null}
                <RibbonButton icon={<Icon name="pen" />} label="标尺" onClick={() => props.onPageChange({ ...page, showRuler: !page.showRuler })} active={page.showRuler !== false} />
                <RibbonButton icon={<Icon name="file" />} label="页码" onClick={() => props.onPageChange({ ...page, footerMode: page.footerMode === "none" ? "both" : "none", showPageNumber: page.footerMode !== "none" })} active={page.footerMode !== "none"} />
                <RibbonButton icon={<Icon name={props.dark ? "sun" : "moon"} />} label={props.dark ? "浅色" : "深色"} onClick={props.onToggleTheme} active={props.dark} />
              </RibbonGroup>
              <RibbonGroup label="回到">
                <RibbonChoice label="回到顶部" onClick={() => scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" })} />
                <RibbonChoice label={`第 ${currentPage} / ${pages} 页`} onClick={() => goPage(currentPage)} />
              </RibbonGroup>
            </>
          ) : null}

          {ribbonTab === "导出" ? (
            <>
              <RibbonGroup label="Word">
                <RibbonButton icon={<Icon name="folder" />} label="导入 docx" onClick={props.onImportDocx} />
                <RibbonButton icon={<Icon name="save" />} label="保存 docx" onClick={props.onSave} />
                <RibbonButton icon={<Icon name="file" />} label="导出副本" onClick={props.onExportDocx} />
              </RibbonGroup>
              <RibbonGroup label="发布">
                <RibbonButton icon={<Icon name="file" />} label="导出 PDF" onClick={props.onExportPdf} />
                <RibbonButton icon={<Icon name="code" />} label="导出 HTML" onClick={props.onExportHtml} />
                <RibbonButton icon={<Icon name="code" />} label="导出 MD" onClick={props.onExportMarkdown} />
              </RibbonGroup>
              <RibbonGroup label="打印">
                <RibbonButton icon={<Icon name="printer" />} label="打印" onClick={props.onPrint} />
              </RibbonGroup>
            </>
          ) : null}
        </div>
      </header>

      <input
        ref={fileRef}
        className="hidden-file"
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          void pickImage(file);
        }}
      />

      <div className={`doc-body${outlineOpen ? " outline-open" : ""}`}>
      {outlineOpen ? (
        <OutlinePane items={outlineItems} active={activeOrdinal} onJump={jumpToHeading} onClose={() => setOutlineOpen(false)} />
      ) : null}
      <main className="paper-scroll" ref={scrollRef} onScroll={handleScroll}>
        {multiColumn && layoutPreview ? (
          <div className="columns-preview">
            <div className="columns-preview-bar">
              <span>原样分栏版式 · {Math.max(1, Math.round(page.columns ?? 1))} 栏 · 共 {pages} 页（与导出 PDF/HTML 一致）</span>
              <button onClick={() => setLayoutPreview(false)}>切换到编辑视图</button>
            </div>
            <iframe ref={previewFrameRef} title="分栏版式预览" className="columns-preview-frame" style={{ width: metrics.pageWidth + 72 }} />
          </div>
        ) : null}
        <div
          className="paper-canvas"
          style={{
            width: metrics.pageWidth,
            height: canvasHeight,
            ...(multiColumn && layoutPreview
              ? { position: "absolute", left: -20000, top: 0, visibility: "hidden" as const, pointerEvents: "none" as const }
              : {}),
            ["--page-w" as string]: `${metrics.pageWidth}px`,
            ["--page-h" as string]: `${metrics.pageHeight}px`,
            ["--page-margin-x" as string]: `${metrics.marginX}px`,
            ["--content-h" as string]: `${metrics.contentHeight}px`,
          }}
        >
          {page.showRuler !== false ? (
            <div className="ruler ruler-h" style={{ top: -24, width: metrics.pageWidth }} aria-hidden="true">
              <span className="ruler-band" style={{ left: 0, width: metrics.marginX }} />
              <span className="ruler-band" style={{ left: metrics.pageWidth - metrics.marginX, width: metrics.marginX }} />
              {horizontalTicks.map((mm) => (
                <span key={`h-${mm}`} className={`ruler-label${mm % 10 === 0 ? " major" : ""}`} style={{ left: mm * MM_TO_PX }}>
                  {mm / 10}
                </span>
              ))}
            </div>
          ) : null}
          {Array.from({ length: pages }).map((_, index) => (
            <div key={`card-${index}`}>
              <div
                className="page-card"
                style={{
                  top: index * stride,
                  height: metrics.pageHeight,
                  width: metrics.pageWidth,
                  background: page.pageColor || undefined,
                  border: page.pageBorder === "none" ? undefined : `${page.pageBorderWidth || 1}pt ${page.pageBorder === "double" ? "double" : "solid"} ${page.pageBorderColor || "#808080"}`,
                  boxShadow: page.pageBorder === "shadow" ? `0 0 0 1pt ${page.pageBorderColor || "#808080"}, 6px 6px 10px rgba(0,0,0,.18)` : undefined,
                }}
              />
              {page.watermark ? (
                <div
                  className={`page-watermark${page.watermarkTiled ? " tiled" : ""}`}
                  style={{
                    top: index * stride,
                    height: metrics.pageHeight,
                    width: metrics.pageWidth,
                    color: page.watermarkColor || "#c0c0c0",
                    opacity: (page.watermarkOpacity ?? 50) / 100,
                  }}
                  aria-hidden="true"
                >
                  {page.watermarkTiled
                    ? Array.from({ length: 6 }).map((_, tile) => <span key={tile}>{page.watermark}</span>)
                    : <span>{page.watermark}</span>}
                </div>
              ) : null}
              {page.showRuler !== false ? (
                <div className="ruler ruler-v" style={{ top: index * stride, height: metrics.pageHeight }} aria-hidden="true">
                  <span className="ruler-band" style={{ top: 0, height: metrics.marginY }} />
                  <span
                    className="ruler-band"
                    style={{ top: metrics.pageHeight - metrics.marginBottom, height: metrics.marginBottom }}
                  />
                  {verticalTicks.map((mm) => (
                    <span key={`v-${mm}`} className={`ruler-label${mm % 10 === 0 ? " major" : ""}`} style={{ top: mm * MM_TO_PX }}>
                      {mm / 10}
                    </span>
                  ))}
                </div>
              ) : null}
              {headerForPage(index) ? (
                <div className="page-header" style={{ top: index * stride + headerTop, width: metrics.pageWidth }}>
                  <span
                    style={{
                      fontFamily: page.headerFont || undefined,
                      fontSize: page.headerSize ? `${page.headerSize}pt` : undefined,
                      fontWeight: page.headerBold ? 700 : undefined
                    }}
                  >
                    {headerForPage(index)}
                  </span>
                </div>
              ) : null}
              {footerText(index) !== "" ? (
                <div
                  className="page-footer"
                  style={{ top: index * stride + footerTop, width: metrics.pageWidth, justifyContent: footerAlign }}
                >
                  <span>{footerText(index)}</span>
                </div>
              ) : null}
            </div>
          ))}
          <div
            className="doc-flow"
            style={{
              width: metrics.pageWidth,
              padding: `${metrics.marginY}px ${metrics.marginX}px ${metrics.marginBottom}px`,
            }}
          >
            <EditorContent editor={editor} />
          </div>
        </div>
      </main>
      </div>

      {stylePanelOpen ? (
        <StylePanel
          styles={customStyles}
          selectedId={activeStyleId}
          counts={styleCounts}
          onClose={() => setStylePanelOpen(false)}
          onSelect={setActiveStyleId}
          onSave={saveStyle}
          onUpdate={editStyle}
          onApply={applyStyle}
          onDelete={deleteStyle}
        />
      ) : null}
      {pageOpen ? (
        <PagePanel
          page={page}
          onClose={() => setPageOpen(false)}
          onApply={(next) => {
            props.onPageChange(next);
            setPageOpen(false);
          }}
        />
      ) : null}
      {commentOpen ? (
        <CommentsPanel
          comments={props.comments}
          selectedText={selectedText}
          activeId={activeComment}
          onClose={() => setCommentOpen(false)}
          onAdd={(body) => addComment(body)}
          onSelect={(id) => selectComment(id)}
          onReply={(id, body) => {
            props.onCommentsChange(
              props.comments.map((item) =>
                item.id === id
                  ? { ...item, replies: [...item.replies, { id: `r-${Date.now().toString(36)}`, body, createdAt: Date.now() }] }
                  : item,
              ),
            );
          }}
          onResolve={(id, resolved) => {
            updateCommentMarks(id, resolved);
            props.onCommentsChange(props.comments.map((item) => (item.id === id ? { ...item, resolved } : item)));
          }}
          onDelete={(id) => {
            updateCommentMarks(id, undefined, true);
            props.onCommentsChange(props.comments.filter((item) => item.id !== id));
            setActiveComment((current) => (current === id ? null : current));
          }}
        />
      ) : null}
      {revisionOpen ? (
        <RevisionsPanel
          items={editor ? listRevisions(editor) : []}
          author={currentAuthor()}
          onAuthorChange={(name) => props.onPageChange({ ...page, revisionAuthor: name })}
          onClose={() => setRevisionOpen(false)}
          onJump={(id) => editor && jumpRevision(editor, id)}
          onAccept={(id) => editor && acceptRevision(editor, id)}
          onReject={(id) => editor && rejectRevision(editor, id)}
          onAcceptAll={() => editor && acceptAllRevisions(editor)}
          onRejectAll={() => editor && rejectAllRevisions(editor)}
        />
      ) : null}
      {referenceOpen ? (
        <ReferencePanel
          footnotes={footnoteItems}
          captions={captionItems}
          selectedText={selectedText}
          onClose={() => setReferenceOpen(false)}
          onAddFootnote={(text) => (editor ? withReferenceChange(() => addFootnote(editor, text)) : false)}
          onUpdateFootnote={(id, text) => (editor ? withReferenceChange(() => updateFootnote(editor, id, text)) : false)}
          onDeleteFootnote={(id) => (editor ? withReferenceChange(() => deleteFootnote(editor, id)) : false)}
          onAddCaption={(kind, text) => (editor ? withReferenceChange(() => addCaption(editor, kind, text)) : false)}
          onRenumber={() => {
            if (!editor) return;
            renumberReferences(editor);
            props.onChange();
            setTick((value) => value + 1);
          }}
          onInsertCrossRef={(id) => (editor ? withReferenceChange(() => insertCrossRef(editor, id)) : false)}
        />
      ) : null}
      {mailOpen ? (
        <MailMergePanel
          editor={editor}
          document={editor ? editor.getJSON() : initialDocument}
          page={page}
          title={title}
          onClose={() => setMailOpen(false)}
          onMerged={(count) => setTocNotice(`邮件合并完成：已生成 ${count} 份 docx`)}
        />
      ) : null}
      {findOpen ? <FindReplacePanel editor={editor} onClose={() => setFindOpen(false)} /> : null}
      {tocNotice ? <div className="doc-toast">{tocNotice}</div> : null}

      <footer className="status-bar">
        {stats ? (
          <div className="stats-pop" role="dialog" aria-label="文档统计">
            <div className="stats-head">
              <strong>文档统计</strong>
              <button onClick={() => setStatsOpen(false)} aria-label="关闭统计">关闭</button>
            </div>
            <dl className="stats-grid">
              <div><dt>字数</dt><dd>{stats.words}</dd></div>
              <div><dt>字符（不计空格）</dt><dd>{stats.chars}</dd></div>
              <div><dt>字符（计空格）</dt><dd>{stats.charsWithSpaces}</dd></div>
              <div><dt>段落</dt><dd>{stats.paragraphs}</dd></div>
              <div><dt>标题</dt><dd>{stats.headings}</dd></div>
              <div><dt>图片</dt><dd>{stats.images}</dd></div>
              <div><dt>表格</dt><dd>{stats.tables}</dd></div>
              <div><dt>页数</dt><dd>{stats.pages}</dd></div>
              <div><dt>阅读时长</dt><dd>{stats.reading}</dd></div>
            </dl>
            <div className="stats-selection">
              {stats.selected ? `选中 ${stats.selected} 个字符（不计空格）` : "未选中文字"}
            </div>
          </div>
        ) : null}
        <div className="status-left">
          <button className={`status-stat${statsOpen ? " active" : ""}`} onClick={() => setStatsOpen((open) => !open)} title="查看文档统计">
            字数 <strong>{words}</strong>
          </button>
          {selectedChars ? <span className="status-selection">选中 {selectedChars} 字</span> : null}
          <span className="status-hide">字符 <strong>{chars}</strong></span>
          <span className={`status-save ${saveState === "error" ? "error" : ""}`}>
            {imageBusy ? "正在插入图片…" : saveState === "error" ? "未能写入磁盘" : dirty ? "有未保存改动" : savedAt ? "已保存到本地" : "尚未保存"}
          </span>
        </div>
        <div className="status-center">
          <span>第 {currentPage} 页 / 共 {pages} 页</span>
        </div>
        <div className="status-right">
          <span>{page.paper || "自定义"}{page.widthMm > page.heightMm ? " · 横" : ""}</span>
          <span className="status-hide">{Math.round(page.widthMm)} × {Math.round(page.heightMm)} mm</span>
          <span className="status-local"><i />本地</span>
        </div>
      </footer>
    </div>
  );
});
