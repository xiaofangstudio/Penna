import type { JSONContent } from "@tiptap/core";
import type { PageSettings } from "./model";

export type LoadedPackage = {
  document: JSONContent;
  page: Partial<PageSettings> | null;
  title: string;
  path: string;
  text: string;
};

export type SaveResult = {
  path: string;
  bytes: number;
};

export type Degradation = {
  kind: string;
  count: number;
  detail: string;
};

export type DocxImport = {
  document: JSONContent;
  page: Partial<PageSettings> | null;
  title: string;
  text: string;
  warnings: Degradation[];
};

export type DocxExport = {
  path: string;
  bytes: number;
  warnings: Degradation[];
};

export function isTauri() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function loadPackage(path: string): Promise<LoadedPackage> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<LoadedPackage>("load_package", { path });
}

export async function savePackage(
  path: string,
  document: JSONContent,
  page: PageSettings,
): Promise<SaveResult> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<SaveResult>("save_package", { path, document, page });
}

export async function importDocx(path: string): Promise<DocxImport> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<DocxImport>("docx_import", { path });
}

export async function exportDocx(path: string, document: JSONContent, page: PageSettings): Promise<DocxExport> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<DocxExport>("docx_export", { path, document, page });
}

export async function pickDocxOpenPath(): Promise<string | null> {
  if (!isTauri()) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const selected = await open({
    title: "导入 docx",
    multiple: false,
    filters: [{ name: "Word 文档", extensions: ["docx"] }],
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickDocxSavePath(title: string): Promise<string | null> {
  if (!isTauri()) return null;
  const { save } = await import("@tauri-apps/plugin-dialog");
  const selected = await save({
    title: "导出 docx",
    defaultPath: `${title || "未命名文档"}.docx`,
    filters: [{ name: "Word 文档", extensions: ["docx"] }],
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickOpenPath(): Promise<string | null> {  if (!isTauri()) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const selected = await open({
    title: "打开 Penna 文档",
    directory: true,
    multiple: false,
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickSavePath(title: string): Promise<string | null> {
  if (!isTauri()) return null;
  const { save } = await import("@tauri-apps/plugin-dialog");
  const selected = await save({
    title: "保存 Penna 文档",
    defaultPath: `${title || "未命名文档"}.penna`,
    filters: [{ name: "Penna 文档", extensions: ["penna"] }],
  });
  return typeof selected === "string" ? selected : null;
}
