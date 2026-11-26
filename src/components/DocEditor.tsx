import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { JSONContent } from "@tiptap/core";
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
import TableCell from "@tiptap/extension-table-cell";
import type { PageMetrics, PageSettings } from "../lib/model";
import { countText, pageMetrics } from "../lib/model";
import { PageGaps } from "../editor/PageGaps";
import { PAGE_GAP_PX, paginate } from "../editor/paginate";
import { DocImage } from "../editor/DocImage";
import { Typography } from "../editor/Typography";
import { PennaMark } from "./BrandMark";
import { FormatBar } from "./FormatBar";
import { Icon } from "./Icons";

export type EditorHandle = {
  getJSON: () => JSONContent;
  getText: () => string;
  focus: (at?: "end") => void;
  setText: (text: string) => void;
  setDocument: (json: JSONContent) => void;
  selectParagraph: (index: number) => boolean;
};

type SaveState = "idle" | "saving" | "saved" | "error";

type Props = {
  document: JSONContent;
  page: PageSettings;
  title: string;
  dirty: boolean;
  saveState: SaveState;
  savedAt: number | null;
  focusEnd?: boolean;
  onChange: () => void;
  onSave: () => void;
  onOpen: () => void;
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

async function imageToDataUrl(file: File) {
  const raw = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.readAsDataURL(file);
  });
  const bitmap = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("图片解码失败"));
    image.src = raw;
  });
  const maxSide = 1400;
  if (bitmap.naturalWidth <= maxSide && raw.length <= 1_800_000) return { src: raw, width: bitmap.naturalWidth, height: bitmap.naturalHeight };
  const scale = Math.min(1, maxSide / bitmap.naturalWidth);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.naturalWidth * scale);
  canvas.height = Math.round(bitmap.naturalHeight * scale);
  const context = canvas.getContext("2d");
  if (!context) return { src: raw, width: bitmap.naturalWidth, height: bitmap.naturalHeight };
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return { src: canvas.toDataURL("image/jpeg", 0.9), width: canvas.width, height: canvas.height };
}

export const DocEditor = forwardRef<EditorHandle, Props>(function DocEditor(props, ref) {
  const { document: initialDocument, page, title, dirty, saveState, savedAt, focusEnd } = props;
  const metrics = useMemo<PageMetrics>(() => pageMetrics(page), [page]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef(0);
  const [pages, setPages] = useState(1);
  const [currentPage, setCurrentPage] = useState(1);
  const [words, setWords] = useState(0);
  const [chars, setChars] = useState(0);
  const [styleOpen, setStyleOpen] = useState(false);
  const [tick, setTick] = useState(0);
  const [imageBusy, setImageBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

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
      Table.configure({ resizable: false, allowTableNodeSelection: true }),
      TableRow,
      TableHeader,
      TableCell,
      DocImage.configure({ allowBase64: true, HTMLAttributes: { class: "doc-image" } }),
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
    },
    onUpdate({ editor: current }) {
      const stats = countText(current.getText());
      setWords(stats.words);
      setChars(stats.chars);
      props.onChange();
      setTick((value) => value + 1);
    },
    onSelectionUpdate() {
      setTick((value) => value + 1);
    },
    onTransaction() {
      setTick((value) => value + 1);
    },
  });

  useImperativeHandle(ref, () => ({
    getJSON: () => (editor ? editor.getJSON() : initialDocument),
    getText: () => (editor ? editor.getText() : ""),
    focus: (at?: "end") => editor?.commands.focus(at ?? null),
    setText: (text: string) => {
      if (!editor) return;
      const content = text.split("\n").map((line) => ({
        type: "paragraph",
        content: line ? [{ type: "text", text: line }] : [],
      }));
      editor.commands.setContent({ type: "doc", content });
      requestAnimationFrame(() => {
        setPages(paginate(editor, metrics).pages);
      });
    },
    setDocument: (json: JSONContent) => {
      if (!editor) return;
      editor.commands.setContent(json);
      requestAnimationFrame(() => {
        setPages(paginate(editor, metrics).pages);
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
  }));

  const repaginate = useCallback(() => {
    if (!editor || editor.isDestroyed) return;
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      const result = paginate(editor, metrics);
      setPages(result.pages);
    });
  }, [editor, metrics]);

  useEffect(() => {
    if (!editor) return;
    const stats = countText(editor.getText());
    setWords(stats.words);
    setChars(stats.chars);
    repaginate();
    const onTransaction = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (!transaction.docChanged) return;
      const nextStats = countText(editor.getText());
      setWords(nextStats.words);
      setChars(nextStats.chars);
      props.onChange();
      repaginate();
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
    return () => {
      editor.off("transaction", onTransaction);
      editor.off("update", onUpdate);
      editor.off("selectionUpdate", onUpdate);
      observer?.disconnect();
      cancelAnimationFrame(rafRef.current);
    };
  }, [editor, repaginate, focusEnd]);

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
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props]);

  const headingLevel = editor
    ? [1, 2, 3, 4, 5, 6].find((level) => editor.isActive("heading", { level })) ??
      (editor.isActive("blockquote") ? -1 : editor.isActive("codeBlock") ? -2 : 0)
    : 0;
  const styleLabel = STYLE_OPTIONS.find((option) => option.level === headingLevel)?.label ?? "正文";
  const stride = metrics.pageHeight + PAGE_GAP_PX;
  const canvasHeight = pages * stride - PAGE_GAP_PX + 64;

  const changeStyle = (level: number) => {
    if (!editor) return;
    if (level === 0) editor.chain().focus().setParagraph().run();
    else if (level === -1) editor.chain().focus().setBlockquote().run();
    else if (level === -2) editor.chain().focus().setCodeBlock().run();
    else editor.chain().focus().setHeading({ level: level as 1 | 2 | 3 | 4 | 5 | 6 }).run();
    setStyleOpen(false);
  };

  const pickImage = async (file: File | undefined) => {
    if (!file || !editor) return;
    setImageBusy(true);
    try {
      const payload = await imageToDataUrl(file);
      editor
        .chain()
        .focus()
        .insertContent({
          type: "image",
          attrs: {
            src: payload.src,
            alt: file.name.replace(/\.(png|jpe?g|webp|gif)$/i, ""),
            width: payload.width,
            height: payload.height,
          },
        })
        .run();
    } finally {
      setImageBusy(false);
    }
  };

  const footerText = (index: number) => {
    const template = page.footer || "第 {page} 页 / 共 {pages} 页";
    return template.replace(/\{page\}/g, String(index + 1)).replace(/\{pages\}/g, String(pages));
  };

  const handleScroll = () => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    const page = Math.floor((scroll.scrollTop + metrics.pageHeight / 3) / stride) + 1;
    setCurrentPage(Math.min(pages, Math.max(1, page)));
  };

  void tick;

  return (
    <div className="doc-shell" data-phase="editor">
      <header className="doc-bar">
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
                {STYLE_OPTIONS.map((option) => (
                  <button
                    key={option.label}
                    className={`style-item level-${option.level} ${option.level === headingLevel ? "active" : ""}`}
                    onClick={() => changeStyle(option.level)}
                  >
                    <span className="style-preview">{option.label}</span>
                    <span className="style-detail">{option.detail}</span>
                    {option.level === headingLevel ? <Icon name="check" size={16} /> : null}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <div className="doc-right">
          <span className="word-chip">{words} 字</span>
          <button className="icon-btn" onClick={props.onOpen} title="打开文档 Ctrl+O">
            <Icon name="folder" />
          </button>
          <button className={`save-btn ${saveState === "saving" ? "saving" : ""}`} onClick={props.onSave} disabled={saveState === "saving"}>
            <Icon name="save" size={18} />
            <span>保存</span>
          </button>
        </div>
      </header>

      <FormatBar editor={editor} revision={tick} onImage={() => fileRef.current?.click()} />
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

      <main className="paper-scroll" ref={scrollRef} onScroll={handleScroll}>
        <div
          className="paper-canvas"
          style={{
            width: metrics.pageWidth,
            height: canvasHeight,
            ["--page-w" as string]: `${metrics.pageWidth}px`,
            ["--page-h" as string]: `${metrics.pageHeight}px`,
            ["--page-margin-x" as string]: `${metrics.marginX}px`,
            ["--content-h" as string]: `${metrics.contentHeight}px`,
          }}
        >
          {Array.from({ length: pages }).map((_, index) => (
            <div key={`card-${index}`}>
              <div className="page-card" style={{ top: index * stride, height: metrics.pageHeight }} />
              <div className="page-header" style={{ top: index * stride + 38, width: metrics.pageWidth }}>
                <span>{page.header || title}</span>
                <span className="page-header-mark">PENNA</span>
              </div>
              <div className="page-footer" style={{ top: index * stride + metrics.pageHeight - 54, width: metrics.pageWidth }}>
                <span>{footerText(index)}</span>
              </div>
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

      <footer className="status-bar">
        <div className="status-left">
          <span>字数 <strong>{words}</strong></span>
          <span className="status-hide">字符 <strong>{chars}</strong></span>
          <span className={`status-save ${saveState === "error" ? "error" : ""}`}>
            {imageBusy ? "正在插入图片…" : saveState === "error" ? "未能写入磁盘" : dirty ? "有未保存改动" : savedAt ? "已写入 .penna" : "尚未保存"}
          </span>
        </div>
        <div className="status-center">
          <span>第 {currentPage} 页 / 共 {pages} 页</span>
        </div>
        <div className="status-right">
          <span>A4</span>
          <span className="status-hide">100%</span>
          <span className="status-local"><i />本地</span>
        </div>
      </footer>
    </div>
  );
});
