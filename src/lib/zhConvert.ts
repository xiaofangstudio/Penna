import type { Editor } from "@tiptap/react";
import type { Mark } from "@tiptap/pm/model";

type Direction = "tw" | "cn";

const converters: Partial<Record<Direction, (text: string) => string>> = {};

async function getConverter(direction: Direction): Promise<(text: string) => string> {
  const cached = converters[direction];
  if (cached) return cached;
  if (direction === "tw") {
    const mod = await import("opencc-js/cn2t");
    const convert = mod.Converter({ from: "cn", to: "tw" }) as unknown as (text: string) => string;
    converters.tw = convert;
    return convert;
  }
  const mod = await import("opencc-js/t2cn");
  const convert = mod.Converter({ from: "t", to: "cn" }) as unknown as (text: string) => string;
  converters.cn = convert;
  return convert;
}

/** 把选区（没有选区时全文）逐节点换字，保留原有标记与结构 */
export async function convertChinese(editor: Editor, direction: Direction): Promise<number> {
  const convert = await getConverter(direction);
  const { state } = editor;
  const { from, to } = state.selection;
  const whole = from === to;
  const start = whole ? 0 : from;
  const end = whole ? state.doc.content.size : to;

  const targets: { from: number; to: number; text: string; marks: readonly Mark[] }[] = [];
  state.doc.nodesBetween(start, end, (node, pos) => {
    if (!node.isText || !node.text) return;
    const nodeStart = Math.max(start, pos);
    const nodeEnd = Math.min(end, pos + node.nodeSize);
    if (nodeStart >= nodeEnd) return;
    const source = node.text.slice(nodeStart - pos, nodeEnd - pos);
    const next = convert(source);
    if (next !== source) targets.push({ from: nodeStart, to: nodeEnd, text: next, marks: node.marks });
  });

  if (targets.length === 0) return 0;
  const tr = state.tr;
  for (const item of targets.reverse()) {
    tr.replaceWith(item.from, item.to, state.schema.text(item.text, item.marks));
  }
  editor.view.dispatch(tr);
  editor.commands.focus();
  return targets.length;
}
