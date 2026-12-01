import { Extension, Mark } from "@tiptap/core";
import type { Editor } from "@tiptap/core";
import type { Mark as PMMark, Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { TextSelection } from "@tiptap/pm/state";

export type RevisionType = "ins" | "del";

export type RevisionItem = {
  id: string;
  type: RevisionType;
  author: string;
  date: string;
  dateMs: number;
  text: string;
  from: number;
  to: number;
};

const INS = "revisionIns";
const DEL = "revisionDel";

let revCounter = 0;
function nextId(): string {
  revCounter += 1;
  return `rev-${Date.now().toString(36)}-${revCounter.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function isoDate(ms: number): string {
  const date = new Date(ms);
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const abs = Math.abs(offset);
  const tz = `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${String(
    date.getMilliseconds(),
  ).padStart(3, "0")}${tz}`;
}

function revisionAttrs() {
  return {
    id: { default: null },
    author: { default: "" },
    date: { default: "" },
    dateMs: { default: 0 },
  };
}

export const RevisionIns = Mark.create({
  name: INS,
  inclusive: false,
  addAttributes: revisionAttrs,
  parseHTML() {
    return [{ tag: "span[data-rev=ins]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", { ...HTMLAttributes, "data-rev": "ins", class: "doc-rev doc-rev-ins" }, 0];
  },
});

export const RevisionDel = Mark.create({
  name: DEL,
  inclusive: false,
  addAttributes: revisionAttrs,
  parseHTML() {
    return [{ tag: "span[data-rev=del]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", { ...HTMLAttributes, "data-rev": "del", class: "doc-rev doc-rev-del" }, 0];
  },
});

function markOf(mark: PMMark): RevisionType | null {
  if (mark.type.name === INS) return "ins";
  if (mark.type.name === DEL) return "del";
  return null;
}

export function listRevisions(editor: Editor): RevisionItem[] {
  const items: RevisionItem[] = [];
  editor.state.doc.descendants((node: PMNode, pos: number) => {
    if (node.type.name !== "text") return;
    for (const mark of node.marks) {
      const type = markOf(mark);
      if (!type) continue;
      items.push({
        id: String(mark.attrs.id ?? ""),
        type,
        author: String(mark.attrs.author ?? ""),
        date: String(mark.attrs.date ?? ""),
        dateMs: Number(mark.attrs.dateMs ?? 0),
        text: node.textContent,
        from: pos,
        to: pos + node.nodeSize,
      });
    }
  });
  return items;
}

type Match = { pos: number; node: PMNode; mark: PMMark; type: RevisionType };

function findRevision(editor: Editor, id: string): Match | null {
  let found: Match | null = null;
  editor.state.doc.descendants((node: PMNode, pos: number) => {
    if (found) return false;
    if (node.type.name !== "text") return true;
    for (const mark of node.marks) {
      const type = markOf(mark);
      if (type && String(mark.attrs.id ?? "") === id) {
        found = { pos, node, mark, type };
        return false;
      }
    }
    return true;
  });
  return found;
}

function stripMark(editor: Editor, tr: Parameters<Editor["view"]["dispatch"]>[0], match: Match) {
  const kept = match.node.marks.filter((mark) => mark.type.name !== match.mark.type.name);
  const fresh = editor.schema.text(match.node.textContent, kept);
  tr.replaceWith(match.pos, match.pos + match.node.nodeSize, fresh);
}

export function makeRevisionMarks(editor: Editor, type: RevisionType, author: string, dateMs: number) {
  const attrs = { id: nextId(), author, date: isoDate(dateMs), dateMs };
  const markType = type === "ins" ? editor.schema.marks[INS] : editor.schema.marks[DEL];
  return markType?.create(attrs) ?? null;
}

/** 把选中文字包成插入修订（保留为正文，标注 ins）。 */
export function markSelectionIns(editor: Editor, author: string): boolean {
  const { state } = editor;
  const { from, to } = state.selection;
  if (from === to) return false;
  const mark = makeRevisionMarks(editor, "ins", author, Date.now());
  if (!mark) return false;
  const tr = state.tr.addMark(from, to, mark);
  editor.view.dispatch(tr);
  return true;
}

/** 把选中文字包成删除修订（文字保留为 del，不消失）。 */
export function markSelectionDel(editor: Editor, author: string): boolean {
  const { state } = editor;
  const { from, to } = state.selection;
  if (from === to) return false;
  const mark = makeRevisionMarks(editor, "del", author, Date.now());
  if (!mark) return false;
  const tr = state.tr.addMark(from, to, mark);
  editor.view.dispatch(tr);
  return true;
}

/** 在文档末尾插入一段带插入修订的段落。 */
export function insertTrackedParagraph(editor: Editor, text: string, author: string): boolean {
  const { state } = editor;
  const mark = makeRevisionMarks(editor, "ins", author, Date.now());
  const textNode = state.schema.text(text, mark ? [mark] : []);
  const paragraph = state.schema.nodes.paragraph.create({}, [textNode]);
  const tr = state.tr.insert(state.doc.content.size, paragraph);
  editor.view.dispatch(tr);
  return true;
}

/** 接受单条：ins 转为正文；del 真正移除。 */
export function acceptRevision(editor: Editor, id: string): boolean {
  const match = findRevision(editor, id);
  if (!match) return false;
  const tr = editor.state.tr;
  if (match.type === "ins") {
    stripMark(editor, tr, match);
  } else {
    tr.delete(match.pos, match.pos + match.node.nodeSize);
  }
  editor.view.dispatch(tr);
  return true;
}

/** 拒绝单条：ins 移除；del 恢复为正文。 */
export function rejectRevision(editor: Editor, id: string): boolean {
  const match = findRevision(editor, id);
  if (!match) return false;
  const tr = editor.state.tr;
  if (match.type === "ins") {
    tr.delete(match.pos, match.pos + match.node.nodeSize);
  } else {
    stripMark(editor, tr, match);
  }
  editor.view.dispatch(tr);
  return true;
}

/** 接受全部：ins 转正文，del 移除。单条事务，一次历史。 */
export function acceptAllRevisions(editor: Editor): boolean {
  const items = listRevisions(editor);
  if (items.length === 0) return false;
  const tr = editor.state.tr;
  const sorted = [...items].sort((a, b) => b.from - a.from);
  for (const item of sorted) {
    const match = findRevision(editor, item.id);
    if (!match) continue;
    if (match.type === "ins") {
      stripMark(editor, tr, match);
    } else {
      tr.delete(match.pos, match.pos + match.node.nodeSize);
    }
  }
  editor.view.dispatch(tr);
  return true;
}

/** 拒绝全部：ins 移除，del 恢复正文。单条事务，一次历史。 */
export function rejectAllRevisions(editor: Editor): boolean {
  const items = listRevisions(editor);
  if (items.length === 0) return false;
  const tr = editor.state.tr;
  const sorted = [...items].sort((a, b) => b.from - a.from);
  for (const item of sorted) {
    const match = findRevision(editor, item.id);
    if (!match) continue;
    if (match.type === "ins") {
      tr.delete(match.pos, match.pos + match.node.nodeSize);
    } else {
      stripMark(editor, tr, match);
    }
  }
  editor.view.dispatch(tr);
  return true;
}

export function jumpRevision(editor: Editor, id: string): boolean {
  const match = findRevision(editor, id);
  if (!match) return false;
  const { state, view } = editor;
  const selection = TextSelection.near(state.doc.resolve(match.pos + 1));
  view.dispatch(state.tr.setSelection(selection));
  view.focus();
  const scroll = view.dom.closest<HTMLElement>(".paper-scroll");
  const coords = view.coordsAtPos(match.pos + 1);
  if (scroll && coords) {
    const scrollRect = scroll.getBoundingClientRect();
    scroll.scrollTop = Math.max(0, coords.top - scrollRect.top + scroll.scrollTop - 120);
  }
  return true;
}

export function revisionSummary(editor: Editor): { insertions: number; deletions: number; authors: string[]; total: number } {
  const items = listRevisions(editor);
  const authors = [...new Set(items.map((item) => item.author).filter(Boolean))];
  return {
    insertions: items.filter((item) => item.type === "ins").length,
    deletions: items.filter((item) => item.type === "del").length,
    authors,
    total: items.length,
  };
}

export type RevisionTrackingState = { enabled: boolean; author: string };

function liveRevisionAttrs(author: string) {
  const dateMs = Date.now();
  return { id: nextId(), author: author || "本地用户", date: isoDate(dateMs), dateMs };
}

function plainMarks(marks: readonly PMMark[]): PMMark[] {
  return marks.filter((mark) => mark.type.name !== INS && mark.type.name !== DEL);
}

/**
 * 真实按键链路：修订开启时，键入 / 粘贴 / 退格 / Delete 直接产生 ins / del 修订；
 * 关闭时全部放行给默认编辑，不产生修订。
 */
export const RevisionTracking = Extension.create<RevisionTrackingState>({
  name: "pennaRevisionTracking",
  addStorage() {
    return { enabled: false, author: "" };
  },
  addProseMirrorPlugins() {
    const extension = this;
    return [
      new Plugin({
        key: new PluginKey("pennaRevisionTracking"),
        props: {
          handleTextInput(view: EditorView, from: number, to: number, text: string) {
            const storage = extension.storage as RevisionTrackingState;
            if (!storage.enabled || !text) return false;
            const { state } = view;
            const insType = state.schema.marks[INS];
            if (!insType) return false;
            const $from = state.selection.$from;
            const beforeNode = $from.nodeBefore;
            const existing =
              state.storedMarks?.find((mark: PMMark) => mark.type.name === INS) ??
              $from.marks().find((mark: PMMark) => mark.type.name === INS) ??
              beforeNode?.marks.find((mark: PMMark) => mark.type.name === INS);
            const insMark = insType.create(existing ? existing.attrs : liveRevisionAttrs(storage.author));
            const marks = [insMark, ...plainMarks($from.marks())];
            const tr = state.tr
              .replaceWith(from, to, state.schema.text(text, marks))
              .setStoredMarks(marks);
            view.dispatch(tr);
            return true;
          },
          handleKeyDown(view: EditorView, event: KeyboardEvent) {
            const storage = extension.storage as RevisionTrackingState;
            if (!storage.enabled) return false;
            const { state } = view;
            const { from, to, empty } = state.selection;
            const delType = state.schema.marks[DEL];
            const insType = state.schema.marks[INS];
            if (!delType) return false;

            if (event.key === "Backspace") {
              event.preventDefault();
              if (!empty) {
                const tr = state.tr.removeMark(from, to, insType).addMark(from, to, delType.create(liveRevisionAttrs(storage.author)));
                view.dispatch(tr);
                return true;
              }
              if (from <= 1) return false;
              const $from = state.selection.$from;
              if (!$from.parent.textContent.length) return false;
              const tr = state.tr.addMark(from - 1, from, delType.create(liveRevisionAttrs(storage.author)));
              view.dispatch(tr);
              return true;
            }

            if (event.key === "Delete") {
              event.preventDefault();
              if (!empty) {
                const tr = state.tr.removeMark(from, to, insType).addMark(from, to, delType.create(liveRevisionAttrs(storage.author)));
                view.dispatch(tr);
                return true;
              }
              if (to >= state.doc.content.size) return false;
              const tr = state.tr.addMark(to, to + 1, delType.create(liveRevisionAttrs(storage.author)));
              view.dispatch(tr);
              return true;
            }

            return false;
          },
          handlePaste(view: EditorView, event: ClipboardEvent) {
            const storage = extension.storage as RevisionTrackingState;
            if (!storage.enabled) return false;
            const text = event.clipboardData?.getData("text/plain");
            if (!text) return false;
            event.preventDefault();
            const { state } = view;
            const insType = state.schema.marks[INS];
            if (!insType) return false;
            const insMark = insType.create(liveRevisionAttrs(storage.author));
            const marks = [insMark, ...plainMarks(state.selection.$from.marks())];
            const flat = text.replace(/\r?\n/g, " ");
            const tr = state.tr.replaceWith(state.selection.from, state.selection.to, state.schema.text(flat, marks));
            view.dispatch(tr);
            return true;
          },
        },
      }),
    ];
  },
});
