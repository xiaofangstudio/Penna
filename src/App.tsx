import { useEffect, useRef, useState } from "react";
import type { JSONContent } from "@tiptap/core";
import { A4_PAGE, EMPTY_DOCUMENT, countText, loadRecent, rememberRecent, titleFromPath, type DocumentPackage, type PageSettings, type RecentDocument } from "./lib/model";
import { loadPackage, pickOpenPath, pickSavePath, savePackage } from "./lib/tauri";
import { Splash } from "./components/Splash";
import { Welcome } from "./components/Welcome";
import { DocEditor, type EditorHandle } from "./components/DocEditor";

type Phase = "splash" | "welcome" | "editor";
type SaveState = "idle" | "saving" | "saved" | "error";

type LeaveIntent = null | { action: () => void };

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
  const [leaveIntent, setLeaveIntent] = useState<LeaveIntent>(null);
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
      back: () => handleBack(),
      editor: {
        setText: (text: string) => editorRef.current?.setText(text),
        setDocument: (json: JSONContent) => editorRef.current?.setDocument(json),
        selectParagraph: (index: number) => editorRef.current?.selectParagraph(index) ?? false,
        getJSON: () => editorRef.current?.getJSON(),
        getText: () => editorRef.current?.getText(),
        focus: (at?: "end") => editorRef.current?.focus(at),
        pages: () => window.document.querySelectorAll(".page-card").length,
      },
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
          ref={editorRef}
          document={document.document}
          page={document.page}
          title={document.title}
          dirty={dirty}
          saveState={saveState}
          savedAt={savedAt}
          focusEnd={focusEnd}
          onChange={handleChange}
          onSave={() => void persist()}
          onOpen={handleOpenFromEditor}
          onBack={handleBack}
        />
      )}

      {error && phase === "editor" ? (
        <div className="toast error" onClick={() => setError(null)}>
          <span>{error}</span>
          <IconClose />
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
