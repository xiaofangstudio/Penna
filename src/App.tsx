import { useEffect, useRef, useState } from "react";
import type { JSONContent } from "@tiptap/core";
import { A4_PAGE, EMPTY_DOCUMENT, countText, loadRecent, rememberRecent, titleFromPath, type DocumentPackage, type PageSettings, type RecentDocument } from "./lib/model";
import { exportDocx, importDocx, loadPackage, pickDocxOpenPath, pickDocxSavePath, pickOpenPath, pickSavePath, savePackage, type Degradation } from "./lib/tauri";
import { Splash } from "./components/Splash";
import { Welcome } from "./components/Welcome";
import { DocEditor, type EditorHandle } from "./components/DocEditor";

type Phase = "splash" | "welcome" | "editor";
type SaveState = "idle" | "saving" | "saved" | "error";

type LeaveIntent = null | { action: () => void };

type DocxNotice = { title: string; intro: string; items: Degradation[] };

const freshDocument = (): DocumentPackage => ({
  document: EMPTY_DOCUMENT,
  page: A4_PAGE,
  title: "未命名文档",
  path: null,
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
  const [leaveIntent, setLeaveIntent] = useState<LeaveIntent>(null);
  const [docxNotice, setDocxNotice] = useState<DocxNotice | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const editorRef = useRef<EditorHandle>(null);
  const documentRef = useRef(document);
  const autosaveTimer = useRef<number | null>(null);
  const lastAutoSave = useRef(0);

  useEffect(() => {
    setRecents(loadRecent());
    const timer = window.setTimeout(() => setPhase((current) => (current === "splash" ? "welcome" : current)), 820);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    documentRef.current = document;
  }, [document]);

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
    setDocument(freshDocument());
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
      const next: DocumentPackage = {
        document: loaded.document ?? EMPTY_DOCUMENT,
        page,
        title: loaded.title || titleFromPath(path),
        path: loaded.path || path,
      };
      setDocument(next);
      setDocKey((key) => key + 1);
      setDirty(false);
      setSaveState("idle");
      setSavedAt(Date.now());
      setFocusEnd(false);
      setPhase("editor");
      const stats = countText(loaded.text ?? "");
      setRecents(rememberRecent({ path: next.path!, title: next.title, words: stats.words, updated: Date.now() }));
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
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
      const next: DocumentPackage = {
        document: loaded.document ?? EMPTY_DOCUMENT,
        page,
        title: loaded.title || titleFromPath(path),
        path: null,
      };
      setDocument(next);
      documentRef.current = next;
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
      if (result.warnings.length > 0) {
        const total = result.warnings.reduce((sum, item) => sum + item.count, 0);
        setDocxNotice({
          title: `docx 已导出 · ${total} 项已降级`,
          intro: "以下内容超出 Penna 的 docx 导出保真范围，已按说明处理；其余样式、表格、图片、页眉页脚已写入。",
          items: result.warnings,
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
      const result = await savePackage(path, content, documentRef.current.page);
      const title = titleFromPath(result.path);
      const next = { ...documentRef.current, path: result.path, title };
      setDocument(next);
      documentRef.current = next;
      setDirty(false);
      setSaveState("saved");
      setSavedAt(Date.now());
      lastAutoSave.current = Date.now();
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

  const handlePageChange = (page: PageSettings) => {
    const next = { ...documentRef.current, page };
    documentRef.current = next;
    setDocument(next);
    handleChange();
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
      editor: {
        setText: (text: string) => editorRef.current?.setText(text),
        setDocument: (json: JSONContent) => editorRef.current?.setDocument(json),
        selectParagraph: (index: number) => editorRef.current?.selectParagraph(index) ?? false,
        getJSON: () => editorRef.current?.getJSON(),
        getText: () => editorRef.current?.getText(),
        focus: (at?: "end") => editorRef.current?.focus(at),
        pages: () => window.document.querySelectorAll(".page-card").length,
        insertToc: () => editorRef.current?.insertToc(),
        refreshToc: () => editorRef.current?.refreshToc(),
        tocInfo: () => editorRef.current?.tocInfo(),
      },
      page: () => ({ ...documentRef.current.page }),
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
          busy={busy}
          error={error}
        />
      ) : (
        <DocEditor
          key={docKey}
          ref={editorRef}
          document={document.document}
          page={document.page}
          title={document.title}
          dirty={dirty}
          saveState={saveState}
          savedAt={savedAt}
          focusEnd={focusEnd}
          onChange={handleChange}
          onPageChange={handlePageChange}
          onSave={() => void persist()}
          onOpen={handleOpenFromEditor}
          onImportDocx={handleImportDocx}
          onExportDocx={handleExportDocx}
          onBack={handleBack}
        />
      )}

      {error && phase === "editor" ? (
        <div className="toast error" onClick={() => setError(null)}>
          <span>{error}</span>
          <IconClose />
        </div>
      ) : null}

      {flash && phase === "editor" ? (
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

