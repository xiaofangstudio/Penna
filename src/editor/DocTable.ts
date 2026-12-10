import { mergeAttributes } from "@tiptap/core";
import TableCell from "@tiptap/extension-table-cell";

/**
 * docx 表格单元格：补上底纹与垂直对齐，导入 Word 表格时不再丢掉表头配色。
 */
export const DocTableCell = TableCell.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      cellShading: {
        default: "",
        parseHTML: (element: HTMLElement) => element.getAttribute("data-cell-shading") ?? "",
        renderHTML: (attributes: Record<string, unknown>) => {
          const value = typeof attributes.cellShading === "string" ? attributes.cellShading : "";
          return value ? { "data-cell-shading": value } : {};
        },
      },
      cellVAlign: {
        default: "top",
        parseHTML: (element: HTMLElement) => element.getAttribute("data-cell-valign") ?? "top",
        renderHTML: (attributes: Record<string, unknown>) => ({
          "data-cell-valign": String(attributes.cellVAlign ?? "top"),
        }),
      },
    };
  },
  renderHTML({ HTMLAttributes }) {
    const parts: string[] = [];
    if (typeof HTMLAttributes.style === "string" && HTMLAttributes.style) parts.push(HTMLAttributes.style);
    const shading = HTMLAttributes["data-cell-shading"];
    if (typeof shading === "string" && shading) parts.push(`background-color:${shading}`);
    const valign = HTMLAttributes["data-cell-valign"];
    if (typeof valign === "string" && valign) parts.push(`vertical-align:${valign}`);
    const attrs: Record<string, unknown> = { ...HTMLAttributes };
    if (parts.length) attrs.style = parts.join(";");
    else delete attrs.style;
    return ["td", mergeAttributes(this.options.HTMLAttributes, attrs), 0];
  },
});
