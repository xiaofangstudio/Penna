import { useEffect, useRef, useState } from "react";
import type { JSONContent } from "@tiptap/core";
import { A4_PAGE, EMPTY_DOCUMENT, countText, forgetRecent, loadRecent, rememberRecent, titleFromPath, type CommentThread, type DocumentPackage, type PageSettings, type RecentDocument } from "./lib/model";
import { exportDocx, exportPdf, getSystemUsername, importDocx, loadPackage, pickDocxOpenPath, pickDocxSavePath, pickExportPath, pickOpenPath, pickSavePath, savePackage, writeTextFile, type Degradation } from "./lib/tauri";
import { documentToMarkdown } from "./lib/markdown";
import { Splash } from "./components/Splash";
import { Welcome } from "./components/Welcome";
import { DocEditor, type EditorHandle } from "./components/DocEditor";

type Phase = "splash" | "welcome" | "editor";
type SaveState = "idle" | "saving" | "saved" | "error";

type LeaveIntent = null | { action: () => void };
type Draft = {
  doc: JSONContent;
  page: PageSettings;
  title: string;
  path: string | null;
  comments: CommentThread[];
  at: number;
  chars: number;
};
const DRAFT_KEY = "penna.draft.v1";
const DRAFT_EVERY = 15000;

type DocxNotice = { title: string; intro: string; items: Degradation[] };

const freshDocument = (): DocumentPackage => ({
  document: EMPTY_DOCUMENT,
  page: A4_PAGE,
  title: "未命名文档",
  path: null,
  comments: [],
});

export function App() {
  const [phase, setPhase] = useState<Phase>("splash");
  const [document, setDocument] = useState<DocumentPackage>(freshDocument);
  const [recents, setRecents] = useState<RecentDocument[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focusEnd, setFocusEnd] = useState(false);
  const [docKey, setDocKey] = useState(0);
  const [comments, setComments] = useState<CommentThread[]>([]);
  const [flash, setFlash] = useState<string | null>(null);
  const [docxNotice, setDocxNotice] = useState<DocxNotice | null>(null);
  const [leaveIntent, setLeaveIntent] = useState<LeaveIntent>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dark, setDark] = useState(() => localStorage.getItem("penna:theme") === "dark");
  const [sysAuthor, setSysAuthor] = useState("本地用户");
  const editorRef = useRef<EditorHandle>(null);
  const documentRef = useRef(document);
  const commentsRef = useRef<CommentThread[]>([]);
  const autosaveTimer = useRef<number | null>(null);
  const lastAutoSave = useRef(0);

  useEffect(() => {
    setRecents(loadRecent());
    const timer = window.setTimeout(() => setPhase((current) => (current === "splash" ? "welcome" : current)), 820);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Draft;
      if (parsed && parsed.doc && parsed.page) setDraft(parsed);
    } catch {
      // 草稿损坏时按没有草稿处理
    }
  }, []);

  useEffect(() => {
    if (phase !== "editor") return;
    const id = window.setInterval(() => {
      const json = editorRef.current?.getJSON();
      if (!json) return;
      const text = editorRef.current?.getText() ?? "";
      const current = documentRef.current;
      const snapshot: Draft = {
        doc: json,
        page: current.page,
        title: current.title,
        path: current.path,
        comments: commentsRef.current,
        at: Date.now(),
        chars: countText(text).chars,
      };
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(snapshot));
      } catch {
        // 本地存储写满时放弃这次快照
      }
    }, DRAFT_EVERY);
    return () => window.clearInterval(id);
  }, [phase]);

  useEffect(() => {
    globalThis.document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("penna:theme", dark ? "dark" : "light");
  }, [dark]);

  useEffect(() => {
    documentRef.current = document;
  }, [document]);

  useEffect(() => {
    void getSystemUsername().then((name) => { if (name) setSysAuthor(name); });
  }, []);

  useEffect(() => {
    if (!flash) return;
    const timer = window.setTimeout(() => setFlash(null), 2600);
    return () => window.clearTimeout(timer);
  }, [flash]);

  useEffect(() => {
    if (phase !== "welcome") return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      if (event.key.toLowerCase() === "n") {
        event.preventDefault();
        createDocument();
      }
      if (event.key.toLowerCase() === "o") {
        event.preventDefault();
        void openDialog();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const createDocument = () => {
    const fresh = freshDocument();
    fresh.page = { ...fresh.page, revisionAuthor: sysAuthor };
    setDocument(fresh);
    setComments([]);
    commentsRef.current = [];
    setDocKey((key) => key + 1);
    setDirty(false);
    setSaveState("idle");
    setSavedAt(null);
    setFocusEnd(true);
    setError(null);
    setPhase("editor");
  };

  const openAt = async (path: string) => {
    setBusy(true);
    setError(null);
    try {
      const loaded = await loadPackage(path);
      const page: PageSettings = { ...A4_PAGE, ...(loaded.page ?? {}) };
      if (!page.revisionAuthor?.trim()) page.revisionAuthor = sysAuthor;
      const threads = Array.isArray(loaded.comments?.threads) ? loaded.comments!.threads! : [];
      const next: DocumentPackage = {
        document: loaded.document ?? EMPTY_DOCUMENT,
        page,
        title: loaded.title || titleFromPath(path),
        path: loaded.legacy ? null : loaded.path || path,
        comments: threads,
      };
      setDocument(next);
      setComments(threads);
      commentsRef.current = threads;
      setDocKey((key) => key + 1);
      setDirty(false);
      setSaveState("idle");
      setSavedAt(Date.now());
      setFocusEnd(false);
      setPhase("editor");
      const stats = countText(loaded.text ?? "");
      if (next.path) {
        setRecents(rememberRecent({ path: next.path, title: next.title, words: stats.words, updated: Date.now() }));
      } else {
        setFlash("旧版 .penna 已打开；另存为 .docx 完成迁移");
      }
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  };

  const removeRecent = (path: string) => {
    forgetRecent(path);
    setRecents(loadRecent());
    setFlash("已从最近文档移除，磁盘上的文件没有动");
  };

  const openDialog = async () => {
    if (busy) return;
    setError(null);
    const path = await pickOpenPath();
    if (path) await openAt(path);
  };

  const importDocxAt = async (path: string) => {
    if (busy) return false;
    setBusy(true);
    setError(null);
    try {
      const loaded = await importDocx(path);
      const page: PageSettings = { ...A4_PAGE, ...(loaded.page ?? {}) };
      if (!page.revisionAuthor?.trim()) page.revisionAuthor = sysAuthor;
      const threads = loaded.comments?.threads ?? [];
      const next: DocumentPackage = {
        document: loaded.document ?? EMPTY_DOCUMENT,
        page,
        title: loaded.title || titleFromPath(path),
        path: null,
        comments: threads,
      };
      setDocument(next);
      documentRef.current = next;
      setComments(threads);
      commentsRef.current = threads;
      setDocKey((key) => key + 1);
      setDirty(true);
      setSaveState("idle");
      setSavedAt(null);
      setFocusEnd(false);
      setPhase("editor");
      if (loaded.warnings.length > 0) {
        const total = loaded.warnings.reduce((sum, item) => sum + item.count, 0);
        setDocxNotice({
          title: `docx 已导入 · ${total} 处高级内容已降级`,
          intro: "下列内容超出 Penna 的 docx 保真范围，已按说明降级为普通内容；已逐项列出，不静默处理。",
          items: loaded.warnings,
        });
      } else {
        setFlash("docx 已导入，未发现降级内容");
      }
      return true;
    } catch (reason) {
      setError(String(reason));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const importDocxDialog = async () => {
    if (busy) return;
    const path = await pickDocxOpenPath();
    if (path) await importDocxAt(path);
  };

  const exportDocxAt = async (target?: string) => {
    if (busy || !editorRef.current) return false;
    const path = target ?? await pickDocxSavePath(documentRef.current.title);
    if (!path) return false;
    setBusy(true);
    setError(null);
    try {
      const result = await exportDocx(path, editorRef.current.getJSON(), documentRef.current.page);
      const commentCount = commentsRef.current.length;
      const warnings = [...result.warnings];
      if (commentCount > 0) {
        warnings.push({
          kind: "批注",
          count: commentCount,
          detail: "此导出副本不写入批注线程与正文标记；用“保存”写入 .docx 会保留批注",
        });
      }
      if (warnings.length > 0) {
        const total = warnings.reduce((sum, item) => sum + item.count, 0);
        setDocxNotice({
          title: commentCount > 0 ? `docx 已导出 · ${total} 处按说明处理` : `docx 已导出 · ${total} 项已降级`,
          intro: "以下内容超出 Penna 的 docx 导出保真范围，已按说明处理；其余样式、表格、图片、页眉页脚已写入。",
          items: warnings,
        });
      } else {
        setFlash(`已导出 ${titleFromPath(path)} · ${result.bytes} B`);
      }
      return true;
    } catch (reason) {
      setError(String(reason));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const persist = async (explicitPath?: string, silent = false) => {
    if (!editorRef.current) return false;
    let path = explicitPath ?? documentRef.current.path;
    if (!path) {
      const picked = await pickSavePath(documentRef.current.title);
      if (!picked) return false;
      path = picked;
    }
    setSaveState("saving");
    setError(null);
    try {
      const content = editorRef.current.getJSON();
      const text = editorRef.current.getText();
      const stats = countText(text);
      const result = await savePackage(path, content, documentRef.current.page, commentsRef.current);
      const title = titleFromPath(result.path);
      const next = { ...documentRef.current, path: result.path, title, comments: commentsRef.current };
      setDocument(next);
      documentRef.current = next;
      setDirty(false);
      setSaveState("saved");
      setSavedAt(Date.now());
      lastAutoSave.current = Date.now();
      localStorage.removeItem(DRAFT_KEY);
      setDraft(null);
      setRecents(rememberRecent({ path: result.path, title, words: stats.words, updated: Date.now() }));
      return true;
    } catch (reason) {
      setSaveState("error");
      setError(String(reason));
      if (!silent) {
        window.setTimeout(() => setSaveState((state) => (state === "error" ? "idle" : state)), 2400);
      }
      return false;
    }
  };

  const handleChange = () => {
    setDirty(true);
    setSaveState((state) => (state === "saving" ? state : "idle"));
  };

  const handleCommentsChange = (next: CommentThread[]) => {
    setComments(next);
    commentsRef.current = next;
    setDocument((current) => ({ ...current, comments: next }));
    handleChange();
  };

  const handlePageChange = (page: PageSettings) => {
    const next = { ...documentRef.current, page };
    documentRef.current = next;
    setDocument(next);
    handleChange();
  };

  const restoreDraft = () => {
    const saved = draft;
    if (!saved) return;
    const next: DocumentPackage = {
      document: saved.doc,
      page: saved.page,
      title: saved.title || "未命名文档",
      path: saved.path,
      comments: Array.isArray(saved.comments) ? saved.comments : [],
    };
    documentRef.current = next;
    commentsRef.current = next.comments;
    setComments(next.comments);
    setDocument(next);
    setDirty(true);
    setSaveState("idle");
    setSavedAt(null);
    setFocusEnd(false);
    setError(null);
    setDocKey((value) => value + 1);
    setPhase("editor");
    localStorage.removeItem(DRAFT_KEY);
    setDraft(null);
  };

  const discardDraft = () => {
    localStorage.removeItem(DRAFT_KEY);
    setDraft(null);
  };

  useEffect(() => {
    if (phase !== "editor") return;
    if (!dirty || !document.path) return;
    if (autosaveTimer.current) window.clearTimeout(autosaveTimer.current);
    autosaveTimer.current = window.setTimeout(() => void persist(document.path ?? undefined, true), 1400);
    return () => {
      if (autosaveTimer.current) window.clearTimeout(autosaveTimer.current);
    };
  }, [dirty, document.path, phase]);

  useEffect(() => {
    if (phase !== "editor") return;
    const timer = window.setInterval(() => {
      if (dirty && documentRef.current.path && Date.now() - lastAutoSave.current > 30000) {
        void persist(documentRef.current.path, true);
      }
    }, 30000);
    return () => window.clearInterval(timer);
  }, [phase, dirty]);

  const guard = (action: () => void) => {
    if (!dirty) {
      action();
      return;
    }
    setLeaveIntent({ action });
  };

  const handleImportDocx = () => guard(() => void importDocxDialog());
  const handleExportDocx = () => void exportDocxAt();

  const noticeForExport = (kind: string) => {
    const pending = commentsRef.current.filter((item) => !item.resolved).length;
    setFlash(pending ? `已导出 ${kind} · ${pending} 条未解决批注未随文导出` : `已导出 ${kind}`);
  };

  const exportPageAt = async (kind: "PDF" | "HTML", extension: "pdf" | "html") => {
    if (!editorRef.current) return;
    const html = await editorRef.current.getPageHtml();
    if (!html) {
      setError("当前文档无法生成分页结果。");
      return;
    }
    const path = await pickExportPath(documentRef.current.title, extension, kind);
    if (!path) return;
    setBusy(true);
    setError(null);
    try {
      if (kind === "PDF") await exportPdf(path, html);
      else await writeTextFile(path, html);
      noticeForExport(kind);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  };

  const exportMarkdownAt = async () => {
    if (!editorRef.current) return;
    const json = editorRef.current.getJSON();
    const text = documentToMarkdown(json, documentRef.current.title);
    const path = await pickExportPath(documentRef.current.title, "md", "Markdown");
    if (!path) return;
    setBusy(true);
    setError(null);
    try {
      await writeTextFile(path, text);
      noticeForExport("Markdown");
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  };

  const printDocument = async () => {
    if (!editorRef.current) return;
    const html = await editorRef.current.getPageHtml();
    if (!html) {
      setError("当前文档无法生成打印分页。");
      return;
    }
    const frame = globalThis.document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none;";
    frame.onload = () => {
      window.setTimeout(() => {
        try {
          frame.contentWindow?.focus();
          frame.contentWindow?.print();
        } finally {
          window.setTimeout(() => frame.remove(), 1200);
        }
      }, 260);
    };
    frame.srcdoc = html;
    globalThis.document.body.appendChild(frame);
  };

  const handleBack = () => guard(() => setPhase("welcome"));
  const handleOpenFromEditor = () => guard(() => void openDialog());

  const resolveLeave = async (kind: "save" | "discard" | "cancel") => {
    if (kind === "cancel") {
      setLeaveIntent(null);
      return;
    }
    const action = leaveIntent?.action;
    setLeaveIntent(null);
    if (kind === "discard") {
      setDirty(false);
      setSaveState("idle");
      action?.();
      return;
    }
    const saved = await persist();
    if (saved) action?.();
  };

  useEffect(() => {
    if (phase === "splash") return;
    (window as unknown as { __penna: unknown }).__penna = {
      newDocument: createDocument,
      openPath: (path: string) => openAt(path),
      saveTo: (path: string) => persist(path),
      save: () => persist(),
      importDocx: (path: string) => importDocxAt(path),
      exportDocx: (path?: string) => exportDocxAt(path),
      docxNotice: () => docxNotice,
      dismissDocxNotice: () => setDocxNotice(null),
      back: () => handleBack(),
      comments: {
        add: (body: string) => editorRef.current?.addComment(body) ?? false,
        select: (id: string) => editorRef.current?.selectComment(id) ?? false,
        marks: () => editorRef.current?.commentMarks() ?? [],
        threads: () => commentsRef.current,
        selection: () => editorRef.current?.selectionText() ?? "",
      },
      search: {
        hits: (query: string, options: { ignoreWidth: boolean; wholeWord: boolean }) =>
          editorRef.current?.searchHits(query, options) ?? [],
      },
      exportHtml: () => editorRef.current?.getPageHtml() ?? Promise.resolve(""),
      exportMarkdown: () => documentToMarkdown(editorRef.current?.getJSON() ?? freshDocument().document, documentRef.current.title),
      exportHtmlTo: async (target: string) => {
        const html = (await editorRef.current?.getPageHtml()) ?? "";
        if (!html) return null;
        return writeTextFile(target, html);
      },
      exportPdfTo: async (target: string) => {
        const html = (await editorRef.current?.getPageHtml()) ?? "";
        if (!html) return null;
        return exportPdf(target, html);
      },
      exportMarkdownTo: async (target: string) =>
        writeTextFile(target, documentToMarkdown(editorRef.current?.getJSON() ?? freshDocument().document, documentRef.current.title)),
      editor: {
        setText: (text: string) => editorRef.current?.setText(text),
        setDocument: (json: JSONContent) => editorRef.current?.setDocument(json),
        selectParagraph: (index: number) => editorRef.current?.selectParagraph(index) ?? false,
        selectImage: () => editorRef.current?.selectImage() ?? false,
        selectBlocks: (start: number, end: number) => editorRef.current?.selectBlocks(start, end) ?? false,
        getJSON: () => editorRef.current?.getJSON(),
        getText: () => editorRef.current?.getText(),
        getHtml: () => editorRef.current?.getHtml(),
        focus: (at?: "end") => editorRef.current?.focus(at),
        pages: () => window.document.querySelectorAll(".page-card").length,
        insertToc: () => editorRef.current?.insertToc(),
        refreshToc: () => editorRef.current?.refreshToc(),
        tocInfo: () => editorRef.current?.tocInfo(),
        setHeadingText: (ordinal: number, text: string) => editorRef.current?.setHeadingText(ordinal, text) ?? false,
        addFootnote: (text: string) => editorRef.current?.addFootnote(text) ?? false,
        footnotes: () => editorRef.current?.footnotes() ?? [],
        updateFootnote: (id: string, text: string) => editorRef.current?.updateFootnote(id, text) ?? false,
        deleteFootnote: (id: string) => editorRef.current?.deleteFootnote(id) ?? false,
        addCaption: (kind: "图" | "表", text: string) => editorRef.current?.addCaption(kind, text) ?? false,
        captions: () => editorRef.current?.captions() ?? [],
        insertCrossRef: (id: string) => editorRef.current?.insertCrossRef(id) ?? false,
        renumberReferences: () => editorRef.current?.renumberReferences(),
        outline: () => editorRef.current?.outline() ?? { count: 0, items: [], active: null, paneOpen: false },
        outlineJump: (ordinal: number) => editorRef.current?.outlineJump(ordinal) ?? false,
        outlineTogglePane: () => editorRef.current?.outlineTogglePane(),
        revisions: () => editorRef.current?.revisions() ?? [],
        revisionSummary: () => editorRef.current?.revisionSummary() ?? { insertions: 0, deletions: 0, authors: [], total: 0 },
        revisionSetAuthor: (name: string) => editorRef.current?.revisionSetAuthor(name),
        revisionTrackInsert: (text: string) => editorRef.current?.revisionTrackInsert(text) ?? false,
        revisionMarkIns: () => editorRef.current?.revisionMarkIns() ?? false,
        revisionMarkDel: () => editorRef.current?.revisionMarkDel() ?? false,
        revisionAccept: (id: string) => editorRef.current?.revisionAccept(id) ?? false,
        revisionReject: (id: string) => editorRef.current?.revisionReject(id) ?? false,
        revisionAcceptAll: () => editorRef.current?.revisionAcceptAll() ?? false,
        revisionRejectAll: () => editorRef.current?.revisionRejectAll() ?? false,
        revisionJump: (id: string) => editorRef.current?.revisionJump(id) ?? false,
        revisionFormatChange: (patch: Record<string, unknown>) => editorRef.current?.revisionFormatChange(patch) ?? false,
        revisionMarkPara: (kind: "ins" | "del") => editorRef.current?.revisionMarkPara(kind) ?? false,
        applyStyle: (styleId: string) => editorRef.current?.applyStyle(styleId) ?? false,
        insertSection: (kind: "nextPage" | "continuous", pgNumStart?: number) => editorRef.current?.insertSection(kind, pgNumStart) ?? false,
      },
      page: () => ({ ...documentRef.current.page }),
      setPage: (settings: PageSettings) => handlePageChange(settings),
      toggleTheme: () => setDark((value) => !value),
      isDark: () => dark,
      state: () => ({
        phase,
        title: documentRef.current.title,
        path: documentRef.current.path,
        dirty,
        saveState,
        recents: loadRecent(),
      }),
    };
  });

  if (phase === "splash") return <Splash />;

  return (
    <>
      {phase === "welcome" ? (
        <Welcome
          recents={recents}
          onNew={createDocument}
          onOpen={() => void openDialog()}
          onOpenRecent={(item) => void openAt(item.path)}
          onRemoveRecent={removeRecent}
          busy={busy}
          error={error}
          draft={draft ? { title: draft.title, chars: draft.chars, at: draft.at, path: draft.path } : null}
          onRestoreDraft={restoreDraft}
          onDiscardDraft={discardDraft}
        />
      ) : (
        <DocEditor
          key={docKey}
          ref={editorRef}
          document={document.document}
          page={document.page}
          title={document.title}
          comments={comments}
          dirty={dirty}
          saveState={saveState}
          savedAt={savedAt}
          focusEnd={focusEnd}
          dark={dark}
          onChange={handleChange}
          onToggleTheme={() => setDark((value) => !value)}
          onCommentsChange={handleCommentsChange}
          onPageChange={handlePageChange}
          onSave={() => void persist()}
          onOpen={handleOpenFromEditor}
          onImportDocx={handleImportDocx}
          onExportDocx={handleExportDocx}
          onExportPdf={() => void exportPageAt("PDF", "pdf")}
          onExportHtml={() => void exportPageAt("HTML", "html")}
          onExportMarkdown={() => void exportMarkdownAt()}
          onPrint={printDocument}
          onBack={handleBack}
        />
      )}

      {error && phase === "editor" ? (
        <div className="toast error" onClick={() => setError(null)}>
          <span>{error}</span>
          <IconClose />
        </div>
      ) : null}

      {flash ? (
        <div className="toast ok" onClick={() => setFlash(null)}>
          <span>{flash}</span>
        </div>
      ) : null}

      {docxNotice ? (
        <div className="modal-scrim">
          <div className="docx-modal">
            <div className="docx-badge">DOCX</div>
            <h2>{docxNotice.title}</h2>
            <p>{docxNotice.intro}</p>
            <ul>
              {docxNotice.items.map((item) => (
                <li key={`${item.kind}-${item.detail}`}>
                  <strong>{item.kind}</strong>
                  <span>{item.count} 处</span>
                  <small>{item.detail}</small>
                </li>
              ))}
            </ul>
            <div className="leave-actions">
              <button className="btn-primary compact" onClick={() => setDocxNotice(null)}>知道了</button>
            </div>
          </div>
        </div>
      ) : null}

      {leaveIntent ? (
        <div className="modal-scrim">
          <div className="leave-modal">
            <div className="leave-icon"><span>!</span></div>
            <h2>这份文档还没保存</h2>
            <p>“{document.title}”有未写入磁盘的改动，离开后可能丢掉。</p>
            <div className="leave-actions">
              <button className="btn-quiet" onClick={() => void resolveLeave("cancel")}>继续编辑</button>
              <button className="btn-quiet danger" onClick={() => void resolveLeave("discard")}>不保存</button>
              <button className="btn-primary compact" onClick={() => void resolveLeave("save")}>保存并继续</button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

function IconClose() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M6 6l12 12M18 6l-12 12" />
    </svg>
  );
}

