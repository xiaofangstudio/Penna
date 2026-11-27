import type { JSONContent } from "@tiptap/core";

const escapeText = (value: string) => value.replace(/([\\`*_{}\[\]<>])/g, "\\$1");

const wrapMarks = (text: string, marks: JSONContent["marks"]): string => {
  if (!marks?.length) return text;
  return marks.reduce((acc, mark) => {
    const name = mark.type;
    const attrs = mark.attrs ?? {};
    switch (name) {
      case "bold":
        return `**${acc}**`;
      case "italic":
        return `*${acc}*`;
      case "strike":
        return `~~${acc}~~`;
      case "code":
        return `\`${acc}\``;
      case "underline":
        return `<u>${acc}</u>`;
      case "link":
        return attrs.href ? `[${acc}](${String(attrs.href)})` : acc;
      default:
        return acc;
    }
  }, text);
};

const inline = (nodes: JSONContent[] | undefined): string => {
  if (!nodes) return "";
  return nodes
    .map((node) => {
      if (node.type === "text") return wrapMarks(escapeText(node.text ?? ""), node.marks);
      if (node.type === "hardBreak") return "  \n";
      if (node.type === "image") {
        const src = String(node.attrs?.src ?? "");
        const alt = String(node.attrs?.alt ?? "");
        return src ? `![${alt}](${src})` : "";
      }
      if (node.type === "docToc") return "";
      return inline(node.content);
    })
    .join("");
};

const cellText = (node: JSONContent): string => {
  const blocks = node.content ?? [];
  return blocks
    .map((block) => inline(block.content).replace(/\n/g, " ").trim())
    .join(" ")
    .replace(/\|/g, "\\|");
};

const table = (node: JSONContent): string => {
  const rows = node.content ?? [];
  if (rows.length === 0) return "";
  const lines = rows.map((row) => {
    const cells = (row.content ?? []).map((cell) => cellText(cell) || " ");
    return `| ${cells.join(" | ")} |`;
  });
  const columns = (rows[0]?.content ?? []).length;
  lines.splice(1, 0, `| ${Array.from({ length: columns }, () => "---").join(" | ")} |`);
  return `${lines.join("\n")}\n`;
};

const list = (node: JSONContent, ordered: boolean, depth: number): string => {
  const items = node.content ?? [];
  return items
    .map((item, index) => {
      const prefix = ordered ? `${index + 1}. ` : "- ";
      const blocks = item.content ?? [];
      const first = blocks[0];
      const rest = blocks.slice(1);
      const head = first ? block(first, depth + 1).trimEnd() : "";
      const tail = rest.map((child) => block(child, depth + 1)).join("");
      return `${"  ".repeat(depth)}${prefix}${head}${tail}`;
    })
    .join("");
};

const block = (node: JSONContent, depth = 0): string => {
  switch (node.type) {
    case "paragraph":
      return `${inline(node.content)}\n\n`;
    case "heading": {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1)));
      return `${"#".repeat(level)} ${inline(node.content)}\n\n`;
    }
    case "bulletList":
      return `${list(node, false, depth)}\n`;
    case "orderedList":
      return `${list(node, true, depth)}\n`;
    case "taskList":
      return `${list(node, false, depth)}\n`;
    case "taskItem": {
      const checked = node.attrs?.checked ? "[x]" : "[ ]";
      return `${checked} ${inline(node.content?.[0]?.content)}\n`;
    }
    case "blockquote": {
      const inner = (node.content ?? []).map((child) => block(child, depth)).join("").trimEnd();
      return `${inner
        .split("\n")
        .map((line) => `> ${line}`)
        .join("\n")}\n\n`;
    }
    case "codeBlock": {
      const language = String(node.attrs?.language ?? "");
      const value = (node.content ?? []).map((child) => child.text ?? "").join("");
      return `\`\`\`${language}\n${value}\n\`\`\`\n\n`;
    }
    case "horizontalRule":
      return "---\n\n";
    case "image": {
      const src = String(node.attrs?.src ?? "");
      const alt = String(node.attrs?.alt ?? "");
      return src ? `![${alt}](${src})\n\n` : "";
    }
    case "table":
      return table(node);
    case "docToc": {
      const items = (node.attrs?.items ?? []) as { text: string; page: number; level: number }[];
      if (!items.length) return "## 目录\n\n";
      return `## 目录\n\n${items
        .map((item) => `${"  ".repeat(Math.max(0, item.level - 1))}- ${item.text}（第 ${item.page} 页）`)
        .join("\n")}\n\n`;
    }
    default:
      if (node.content) return node.content.map((child) => block(child, depth)).join("");
      return "";
  }
};

export function documentToMarkdown(document: JSONContent, title: string): string {
  const body = (document.content ?? []).map((node) => block(node)).join("");
  const heading = title.trim() ? `# ${title.trim()}\n\n` : "";
  return `${heading}${body}`.replace(/\n{4,}/g, "\n\n\n").trimEnd() + "\n";
}
