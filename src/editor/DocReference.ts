import { Node, mergeAttributes } from "@tiptap/core";
import type { Editor } from "@tiptap/core";

export type Footnote = { id: string; text: string };
export type Caption = { id: string; kind: "图" | "表"; number: number; text: string };
export type CrossRef = { targetId: string; kind: "图" | "表"; number: number };

const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export const FootnoteRef = Node.create({
  name: "footnoteRef",
  inline: true,
  group: "inline",
  atom: true,
  selectable: false,
  addAttributes() {
    return {
      id: { default: null },
      number: { default: 1 },
    };
  },
  parseHTML() {
    return [
      {
        tag: "sup[data-footnote-id]",
        getAttrs: (element) => ({
          id: (element as HTMLElement).getAttribute("data-footnote-id"),
          number: Number((element as HTMLElement).textContent ?? "1") || 1,
        }),
      },
    ];
  },
  renderHTML({ node }) {
    return [
      "sup",
      {
        "data-footnote-id": node.attrs.id,
        class: "doc-footnote-ref",
        title: `脚注 ${node.attrs.number}`,
      },
      String(node.attrs.number ?? 1),
    ];
  },
});

export const FootnoteList = Node.create({
  name: "footnoteList",
  group: "block",
  atom: true,
  selectable: false,
  addAttributes() {
    return {
      notes: { default: [] as Footnote[] },
    };
  },
  parseHTML() {
    return [{ tag: "section[data-footnote-list]" }];
  },
  renderHTML({ node }) {
    const notes = (node.attrs.notes ?? []) as Footnote[];
    if (!notes.length) return ["div", { class: "doc-footnote-list empty" }];
    return [
      "section",
      { "data-footnote-list": "true", class: "doc-footnote-list" },
      ["div", { class: "doc-footnote-title" }, "脚注"],
      ...notes.map((note, index) => [
        "p",
        { class: "doc-footnote-item", "data-footnote-note": note.id },
        ["sup", { class: "doc-footnote-num" }, String(index + 1)],
        ["span", { class: "doc-footnote-text" }, note.text],
      ]),
    ];
  },
});

export const CaptionLine = Node.create({
  name: "captionLine",
  group: "block",
  content: "inline*",
  defining: true,
  addAttributes() {
    return {
      id: { default: null },
      kind: { default: "图" },
      number: { default: 1 },
    };
  },
  parseHTML() {
    return [
      {
        tag: "p[data-caption-kind]",
        getAttrs: (element) => ({
          id: (element as HTMLElement).getAttribute("data-caption-id"),
          kind: ((element as HTMLElement).getAttribute("data-caption-kind") as "图" | "表") || "图",
          number: Number((element as HTMLElement).getAttribute("data-caption-number") ?? "1") || 1,
        }),
      },
    ];
  },
  renderHTML({ node, HTMLAttributes }) {
    const number = Number(node.attrs.number ?? 1);
    return [
      "p",
      mergeAttributes(HTMLAttributes, {
        "data-caption-kind": node.attrs.kind,
        "data-caption-id": node.attrs.id,
        "data-caption-number": number,
        class: "doc-caption",
      }),
      ["span", { class: "doc-caption-prefix", contenteditable: "false" }, `${node.attrs.kind} ${number}`],
      ["span", { class: "doc-caption-body" }, 0],
    ];
  },
});

export const CrossRef = Node.create({
  name: "crossRef",
  inline: true,
  group: "inline",
  atom: true,
  selectable: false,
  addAttributes() {
    return {
      targetId: { default: null },
      kind: { default: "图" },
      number: { default: 1 },
    };
  },
  parseHTML() {
    return [
      {
        tag: "span[data-cross-ref]",
        getAttrs: (element) => ({
          targetId: (element as HTMLElement).getAttribute("data-cross-ref"),
          kind: ((element as HTMLElement).getAttribute("data-cross-kind") as "图" | "表") || "图",
          number: Number((element as HTMLElement).getAttribute("data-cross-number") ?? "1") || 1,
        }),
      },
    ];
  },
  renderHTML({ node }) {
    return [
      "span",
      {
        "data-cross-ref": node.attrs.targetId,
        "data-cross-kind": node.attrs.kind,
        "data-cross-number": node.attrs.number,
        class: "doc-cross-ref",
      },
      `${node.attrs.kind} ${node.attrs.number}`,
    ];
  },
});

function listPos(doc: Editor["state"]["doc"]): number | null {
  let found: number | null = null;
  doc.descendants((node, pos) => {
    if (node.type.name === "footnoteList") found = pos;
  });
  return found;
}

export function listFootnotes(editor: Editor): Footnote[] {
  let notes: Footnote[] = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name === "footnoteList") notes = ((node.attrs.notes ?? []) as Footnote[]).slice();
  });
  return notes;
}

export function listCaptions(editor: Editor): Caption[] {
  const items: Caption[] = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name !== "captionLine") return;
    items.push({
      id: String(node.attrs.id ?? ""),
      kind: (node.attrs.kind ?? "图") as "图" | "表",
      number: Number(node.attrs.number ?? 1),
      text: node.textContent.trim(),
    });
  });
  return items;
}

export function renumberReferences(editor: Editor) {
  if (editor.isDestroyed) return;
  const captionPositions: { pos: number; attrs: Record<string, unknown>; number: number }[] = [];
  const crossPositions: { pos: number; attrs: Record<string, unknown> }[] = [];
  const footPositions: { pos: number; attrs: Record<string, unknown> }[] = [];
  let notes: Footnote[] = [];
  const counts: Record<string, number> = { 图: 0, 表: 0 };
  const ids = new Map<string, { kind: "图" | "表"; number: number }>();
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "footnoteList") {
      notes = ((node.attrs.notes ?? []) as Footnote[]).slice();
      return;
    }
    if (node.type.name === "footnoteRef") {
      footPositions.push({ pos, attrs: node.attrs as Record<string, unknown> });
      return;
    }
    if (node.type.name === "crossRef") {
      crossPositions.push({ pos, attrs: node.attrs as Record<string, unknown> });
      return;
    }
    if (node.type.name === "captionLine") {
      const kind = ((node.attrs.kind ?? "图") as "图" | "表");
      counts[kind] += 1;
      const number = counts[kind];
      captionPositions.push({ pos, attrs: node.attrs as Record<string, unknown>, number });
      if (node.attrs.id) ids.set(String(node.attrs.id), { kind, number });
    }
  });
  const noteNumber = new Map(notes.map((note, index) => [note.id, index + 1]));
  let tr = editor.state.tr;
  for (const item of captionPositions) {
    if (Number(item.attrs.number) !== item.number) {
      tr = tr.setNodeMarkup(item.pos, undefined, { ...item.attrs, number: item.number });
    }
  }
  for (const item of footPositions) {
    const number = noteNumber.get(String(item.attrs.id)) ?? 0;
    if (Number(item.attrs.number) !== number) tr = tr.setNodeMarkup(item.pos, undefined, { ...item.attrs, number });
  }
  for (const item of crossPositions) {
    const target = ids.get(String(item.attrs.targetId));
    if (!target) continue;
    if (item.attrs.kind !== target.kind || Number(item.attrs.number) !== target.number) {
      tr = tr.setNodeMarkup(item.pos, undefined, { ...item.attrs, kind: target.kind, number: target.number });
    }
  }
  if (tr.docChanged) editor.view.dispatch(tr);
}

export function addFootnote(editor: Editor, text: string) {
  const body = text.trim();
  if (!body) return false;
  const selection = editor.state.selection;
  const id = uid("fn");
  const notes = listFootnotes(editor);
  const ref = editor.schema.nodes.footnoteRef;
  const list = editor.schema.nodes.footnoteList;
  if (!ref || !list) return false;
  const node = ref.create({ id, number: notes.length + 1 });
  let tr = editor.state.tr.insert(selection.to, node);
  const found = listPos(tr.doc);
  if (found === null) {
    tr.insert(tr.doc.content.size, list.create({ notes: [...notes, { id, text: body }] }));
  } else {
    const existing = tr.doc.nodeAt(found);
    if (!existing) return false;
    tr.setNodeMarkup(found, undefined, { notes: [...notes, { id, text: body }] });
  }
  editor.view.dispatch(tr);
  renumberReferences(editor);
  editor.commands.focus();
  return true;
}

export function updateFootnote(editor: Editor, id: string, text: string) {
  const notes = listFootnotes(editor);
  if (!notes.some((note) => note.id === id)) return false;
  const next = notes.map((note) => (note.id === id ? { ...note, text: text.trim() } : note));
  const found = listPos(editor.state.doc);
  if (found === null) return false;
  editor.view.dispatch(editor.state.tr.setNodeMarkup(found, undefined, { notes: next }));
  renumberReferences(editor);
  return true;
}

export function deleteFootnote(editor: Editor, id: string) {
  const refs: number[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "footnoteRef" && node.attrs.id === id) refs.push(pos);
  });
  if (refs.length) {
    let tr = editor.state.tr;
    for (const pos of refs.sort((a, b) => b - a)) tr = tr.delete(pos, pos + 1);
    editor.view.dispatch(tr);
  }
  const notes = listFootnotes(editor).filter((note) => note.id !== id);
  const found = listPos(editor.state.doc);
  if (found !== null) {
    const node = editor.state.doc.nodeAt(found);
    if (!node) return false;
    if (!notes.length) editor.view.dispatch(editor.state.tr.delete(found, found + node.nodeSize));
    else editor.view.dispatch(editor.state.tr.setNodeMarkup(found, undefined, { notes }));
  }
  renumberReferences(editor);
  return true;
}

export function addCaption(editor: Editor, kind: "图" | "表", text: string) {
  const selection = editor.state.selection;
  const type = editor.schema.nodes.captionLine;
  if (!type) return false;
  const id = uid(kind === "图" ? "fig" : "tbl");
  let pos = selection.$to.pos;
  try {
    if (selection.$to.depth > 0) pos = selection.$to.after(selection.$to.depth);
  } catch {
    pos = editor.state.doc.content.size;
  }
  for (let guard = 0; guard < 12; guard += 1) {
    const existing = editor.state.doc.nodeAt(pos);
    if (existing?.type.name !== "captionLine") break;
    pos += existing.nodeSize;
  }
  if (pos > editor.state.doc.content.size) pos = editor.state.doc.content.size;
  const node = type.create({ id, kind, number: 1 }, text.trim() ? editor.schema.text(text.trim()) : undefined);
  const tr = editor.state.tr.insert(pos, node);
  editor.view.dispatch(tr);
  renumberReferences(editor);
  editor.commands.focus();
  return true;
}

export function insertCrossRef(editor: Editor, targetId: string) {
  const captions = listCaptions(editor);
  const target = captions.find((item) => item.id === targetId);
  if (!target) return false;
  const type = editor.schema.nodes.crossRef;
  if (!type) return false;
  const node = type.create({ targetId, kind: target.kind, number: target.number });
  editor.view.dispatch(editor.state.tr.insert(editor.state.selection.to, node));
  renumberReferences(editor);
  editor.commands.focus();
  return true;
}
