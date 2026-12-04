import { Extension, Mark } from "@tiptap/core";
import type { Editor } from "@tiptap/core";
import type { Mark as PMMark, Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { TextSelection } from "@tiptap/pm/state";

export type RevisionType = "ins" | "del" | "format" | "pins" | "pdel";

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
const FORMAT = "revisionFormat";

export type FormatSnapshot = {
  bold: boolean;
  color: string | null;
  fontFamily: string | null;
  fontSize: string | null;
};

let revCounter = 0;
function nextId(): string {
  revCounter += 1;
  return `rev-${Date.now().toString(36)}-${revCounter.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

/** 段落级持久化属性（段落标记修订 / 内置样式 id / 分节），仅存 JSON，不渲染到 HTML。 */
export const DocRevisionAttrs = Extension.create({
  name: "pennaRevisionAttrs",
  addGlobalAttributes() {
    const nullAttr = { default: null };
    return [
      {
        types: ["paragraph", "heading"],
        attributes: {
          revIns: nullAttr,
          revDel: nullAttr,
          styleId: nullAttr,
          sectionBreak: nullAttr,
        },
      },
    ];
  },
});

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

export const RevisionFormat = Mark.create({
  name: FORMAT,
  inclusive: false,
  addAttributes() {
    return {
      id: { default: null },
      author: { default: "" },
      date: { default: "" },
      dateMs: { default: 0 },
      old: { default: null },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-rev=format]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", { ...HTMLAttributes, "data-rev": "format", class: "doc-rev doc-rev-format" }, 0];
  },
});

function markOf(mark: PMMark): RevisionType | null {
  if (mark.type.name === INS) return "ins";
  if (mark.type.name === DEL) return "del";
  if (mark.type.name === FORMAT) return "format";
  return null;
}

function revAttr(rev: unknown): { id: string; author: string; date: string; dateMs: number } {
  const item = (rev ?? {}) as Record<string, unknown>;
  return {
    id: String(item.id ?? ""),
    author: String(item.author ?? ""),
    date: String(item.date ?? ""),
    dateMs: Number(item.dateMs ?? 0),
  };
}

export function listRevisions(editor: Editor): RevisionItem[] {
  const items: RevisionItem[] = [];
  editor.state.doc.descendants((node: PMNode, pos: number) => {
    if (node.type.name === "text") {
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
      return;
    }
    if (node.attrs?.revIns) {
      const meta = revAttr(node.attrs.revIns);
      items.push({ ...meta, type: "pins", text: node.textContent, from: pos, to: pos + node.nodeSize });
    }
    if (node.attrs?.revDel) {
      const meta = revAttr(node.attrs.revDel);
      items.push({ ...meta, type: "pdel", text: node.textContent, from: pos, to: pos + node.nodeSize });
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

type ParagraphMatch = { node: PMNode; offset: number; kind: "pins" | "pdel"; rev: Record<string, unknown> };

function findParagraph(editor: Editor, id: string): ParagraphMatch | null {
  let found: ParagraphMatch | null = null;
  editor.state.doc.forEach((node, offset) => {
    if (found) return;
    const ins = node.attrs?.revIns as Record<string, unknown> | undefined;
    const del = node.attrs?.revDel as Record<string, unknown> | undefined;
    if (ins && String(ins.id ?? "") === id) found = { node, offset, kind: "pins", rev: ins };
    else if (del && String(del.id ?? "") === id) found = { node, offset, kind: "pdel", rev: del };
  });
  return found;
}

function findFormat(editor: Editor, id: string): Match | null {
  let found: Match | null = null;
  editor.state.doc.descendants((node: PMNode, pos: number) => {
    if (found || node.type.name !== "text") return true;
    const mark = node.marks.find((m) => m.type.name === FORMAT && String(m.attrs.id ?? "") === id);
    if (mark) found = { pos, node, mark, type: "format" };
    return true;
  });
  return found;
}

function applySnapshot(editor: Editor, tr: Parameters<Editor["view"]["dispatch"]>[0], from: number, to: number, snap: FormatSnapshot) {
  const boldType = editor.state.schema.marks.bold;
  const tsType = editor.state.schema.marks.textStyle;
  if (boldType) {
    if (snap.bold) tr.addMark(from, to, boldType.create());
    else tr.removeMark(from, to, boldType);
  }
  if (tsType) {
    tr.removeMark(from, to, tsType);
    const attrs: Record<string, string> = {};
    if (snap.color) attrs.color = snap.color;
    if (snap.fontFamily) attrs.fontFamily = snap.fontFamily;
    if (snap.fontSize) attrs.fontSize = snap.fontSize;
    if (Object.keys(attrs).length) tr.addMark(from, to, tsType.create(attrs));
  }
}

function clearParagraphRev(tr: Parameters<Editor["view"]["dispatch"]>[0], match: ParagraphMatch) {
  const key = match.kind === "pins" ? "revIns" : "revDel";
  const attrs = { ...match.node.attrs };
  delete attrs[key];
  tr.setNodeMarkup(match.offset, undefined, attrs);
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

function snapshotFromMarks(marks: readonly PMMark[]): FormatSnapshot {
  const bold = marks.some((mark) => mark.type.name === "bold");
  const textStyle = marks.find((mark) => mark.type.name === "textStyle")?.attrs;
  return {
    bold,
    color: (textStyle?.color as string | null | undefined) ?? null,
    fontFamily: (textStyle?.fontFamily as string | null | undefined) ?? null,
    fontSize: (textStyle?.fontSize as string | null | undefined) ?? null,
  };
}

function textStyleAttrs(marks: readonly PMMark[], patch: Partial<FormatSnapshot>): Record<string, string> {
  const existing = marks.find((mark) => mark.type.name === "textStyle")?.attrs ?? {};
  const merged: Record<string, string> = {};
  if (existing.color) merged.color = String(existing.color);
  if (existing.fontFamily) merged.fontFamily = String(existing.fontFamily);
  if (existing.fontSize) merged.fontSize = String(existing.fontSize);
  if (patch.color != null) merged.color = patch.color;
  if (patch.fontFamily != null) merged.fontFamily = patch.fontFamily;
  if (patch.fontSize != null) merged.fontSize = patch.fontSize;
  return merged;
}

/**
 * 修订开启时改格式：先快照旧格式，应用新格式，并挂一条格式修订（rPrChange 语义）。
 * 接受留新格式，拒绝回滚旧格式。
 */
export function applyTrackedFormat(editor: Editor, author: string, patch: Partial<FormatSnapshot>): boolean {
  const { state } = editor;
  const { from, to } = state.selection;
  const old = snapshotFromMarks(state.selection.$from.marks());
  const tr = state.tr;
  const boldType = state.schema.marks.bold;
  const tsType = state.schema.marks.textStyle;
  if (patch.bold !== undefined && boldType) {
    if (patch.bold) tr.addMark(from, to, boldType.create());
    else tr.removeMark(from, to, boldType);
  }
  if (tsType && (patch.color != null || patch.fontFamily != null || patch.fontSize != null)) {
    const attrs = textStyleAttrs(state.selection.$from.marks(), patch);
    tr.removeMark(from, to, tsType);
    tr.addMark(from, to, tsType.create(attrs));
  }
  const formatType = state.schema.marks[FORMAT];
  if (formatType) {
    tr.addMark(from, to, formatType.create({ ...liveRevisionAttrs(author), old }));
  }
  editor.view.dispatch(tr);
  return true;
}

function topLevelAt(editor: Editor, pos: number): { node: PMNode; offset: number } | null {
  let target: { node: PMNode; offset: number } | null = null;
  editor.state.doc.forEach((node, offset) => {
    if (target) return;
    if (pos >= offset && pos <= offset + node.nodeSize) target = { node, offset };
  });
  return target;
}

/** 把当前段落的段落标记标为插入 / 删除修订（块级标记，不改动文字）。 */
export function annotateParagraphMark(editor: Editor, kind: "ins" | "del", author: string): boolean {
  const { state } = editor;
  const target = topLevelAt(editor, state.selection.from);
  if (!target) return false;
  const key = kind === "ins" ? "revIns" : "revDel";
  const other = kind === "ins" ? "revDel" : "revIns";
  const attrs = { ...target.node.attrs, [key]: liveRevisionAttrs(author) };
  delete attrs[other];
  const tr = state.tr.setNodeMarkup(target.offset, undefined, attrs);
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

/** 接受单条：ins 转正文；del 移除；格式修订留新格式；段落标记落定。 */
export function acceptRevision(editor: Editor, id: string): boolean {
  const para = findParagraph(editor, id);
  if (para) {
    const tr = editor.state.tr;
    if (para.kind === "pdel") tr.delete(para.offset, para.offset + para.node.nodeSize);
    else clearParagraphRev(tr, para);
    editor.view.dispatch(tr);
    return true;
  }
  const format = findFormat(editor, id);
  if (format) {
    const tr = editor.state.tr;
    stripMark(editor, tr, { ...format, mark: format.mark });
    editor.view.dispatch(tr);
    return true;
  }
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

/** 拒绝单条：ins 移除；del 恢复正文；格式修订回滚旧格式；段落标记拆回/合并。 */
export function rejectRevision(editor: Editor, id: string): boolean {
  const para = findParagraph(editor, id);
  if (para) {
    const tr = editor.state.tr;
    if (para.kind === "pins") {
      tr.delete(para.offset, para.offset + para.node.nodeSize);
    } else {
      clearParagraphRev(tr, para);
    }
    editor.view.dispatch(tr);
    return true;
  }
  const format = findFormat(editor, id);
  if (format) {
    const old = (format.mark.attrs.old ?? {}) as FormatSnapshot;
    const tr = editor.state.tr;
    applySnapshot(editor, tr, format.pos, format.pos + format.node.nodeSize, old);
    const fmtType = editor.state.schema.marks[FORMAT];
    if (fmtType) tr.removeMark(format.pos, format.pos + format.node.nodeSize, fmtType);
    editor.view.dispatch(tr);
    return true;
  }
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

/** 接受全部：ins 转正文、del 移除、格式留新、段落标记落定。单条事务，一次历史。 */
export function acceptAllRevisions(editor: Editor): boolean {
  const items = listRevisions(editor);
  if (items.length === 0) return false;
  const tr = editor.state.tr;
  const sorted = [...items].sort((a, b) => b.from - a.from);
  for (const item of sorted) {
    if (item.type === "pins" || item.type === "pdel") {
      const para = findParagraph(editor, item.id);
      if (!para) continue;
      if (para.kind === "pdel") tr.delete(para.offset, para.offset + para.node.nodeSize);
      else clearParagraphRev(tr, para);
      continue;
    }
    if (item.type === "format") {
      const format = findFormat(editor, item.id);
      if (format) stripMark(editor, tr, { ...format, mark: format.mark });
      continue;
    }
    const match = findRevision(editor, item.id);
    if (!match) continue;
    if (match.type === "ins") stripMark(editor, tr, match);
    else tr.delete(match.pos, match.pos + match.node.nodeSize);
  }
  editor.view.dispatch(tr);
  return true;
}

/** 拒绝全部：ins 移除、del 恢复正文、格式回滚旧、段落标记拆回/合并。单条事务，一次历史。 */
export function rejectAllRevisions(editor: Editor): boolean {
  const items = listRevisions(editor);
  if (items.length === 0) return false;
  const tr = editor.state.tr;
  const sorted = [...items].sort((a, b) => b.from - a.from);
  for (const item of sorted) {
    if (item.type === "pins" || item.type === "pdel") {
      const para = findParagraph(editor, item.id);
      if (!para) continue;
      if (para.kind === "pins") tr.delete(para.offset, para.offset + para.node.nodeSize);
      else clearParagraphRev(tr, para);
      continue;
    }
    if (item.type === "format") {
      const format = findFormat(editor, item.id);
      if (!format) continue;
      const old = (format.mark.attrs.old ?? {}) as FormatSnapshot;
      applySnapshot(editor, tr, format.pos, format.pos + format.node.nodeSize, old);
      const fmtType = editor.state.schema.marks[FORMAT];
      if (fmtType) tr.removeMark(format.pos, format.pos + format.node.nodeSize, fmtType);
      continue;
    }
    const match = findRevision(editor, item.id);
    if (!match) continue;
    if (match.type === "ins") tr.delete(match.pos, match.pos + match.node.nodeSize);
    else stripMark(editor, tr, match);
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

            if (event.key === "Enter") {
              event.preventDefault();
              const $from = state.selection.$from;
              const tr = state.tr.split($from.pos, $from.depth);
              const cursor = tr.selection.$from;
              let targetOffset: number | null = null;
              tr.doc.forEach((node, offset) => {
                if (targetOffset !== null) return;
                if (cursor.pos >= offset && cursor.pos <= offset + node.nodeSize) targetOffset = offset;
              });
              if (targetOffset !== null) {
                const node = tr.doc.nodeAt(targetOffset as number);
                if (node) {
                  const attrs = { ...node.attrs, revIns: liveRevisionAttrs(storage.author) };
                  tr.setNodeMarkup(targetOffset as number, undefined, attrs);
                }
              }
              view.dispatch(tr);
              return true;
            }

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
