import { useMemo, useState } from "react";
import type { JSONContent } from "@tiptap/core";
import type { PageSettings } from "../lib/model";
import { exportDocx } from "../lib/tauri";
import { Icon } from "./Icons";

type Row = Record<string, string>;

type Props = {
  editor: any;
  document: JSONContent;
  page: PageSettings;
  title: string;
  onClose: () => void;
  onMerged: (count: number) => void;
};

const TOKEN = (field: string) => `«${field}»`;

function parseCsv(text: string): { fields: string[]; rows: Row[] } {
  const clean = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines: string[][] = [];
  let cell = "";
  let row: string[] = [];
  let quoted = false;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      lines.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell.length || row.length) {
    row.push(cell);
    lines.push(row);
  }
  const nonEmpty = lines.filter((line) => line.some((value) => value.trim() !== ""));
  if (!nonEmpty.length) return { fields: [], rows: [] };
  const fields = nonEmpty[0].map((value, index) => value.trim() || `列${index + 1}`);
  const rows = nonEmpty.slice(1).map((line) => {
    const record: Row = {};
    fields.forEach((field, index) => {
      record[field] = (line[index] ?? "").trim();
    });
    return record;
  });
  return { fields, rows };
}

function mergeJson(node: JSONContent, row: Row): JSONContent {
  if (node.type === "text" && typeof node.text === "string") {
    let text = node.text;
    for (const [key, value] of Object.entries(row)) text = text.split(TOKEN(key)).join(value);
    return { ...node, text };
  }
  if (Array.isArray(node.content)) {
    return { ...node, content: node.content.map((child) => mergeJson(child, row)) };
  }
  return node;
}

function collectText(node: JSONContent): string {
  if (node.type === "text") return node.text ?? "";
  return (node.content ?? []).map(collectText).join("");
}

function safeName(value: string) {
  return value.replace(/[\\/:*?"<>|]/g, "_").slice(0, 40) || "合并文档";
}

export function MailMergePanel({ editor, document, page, title, onClose, onMerged }: Props) {
  const [fields, setFields] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [source, setSource] = useState("");
  const [active, setActive] = useState(0);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [joinPath, setJoinPath] = useState("");

  const preview = useMemo(() => {
    const row = rows[active] ?? {};
    let text = collectText(document);
    for (const [key, value] of Object.entries(row)) text = text.split(TOKEN(key)).join(value || `（${key}）`);
    return text.slice(0, 220);
  }, [document, rows, active]);

  const load = async (file: File) => {
    const text = await file.text();
    const parsed = parseCsv(text);
    setFields(parsed.fields);
    setRows(parsed.rows);
    setSource(file.name);
    setActive(0);
    setNotice(parsed.rows.length ? `已读取 ${parsed.rows.length} 条收件人，${parsed.fields.length} 个字段` : "没有读到数据行");
  };

  const insert = (field: string) => {
    editor?.chain().focus().insertContent(TOKEN(field)).run();
    setNotice(`已插入合并域 ${TOKEN(field)}`);
  };

  const merge = async () => {
    if (!rows.length) {
      setNotice("先选择收件人 CSV");
      return;
    }
    if (!joinPath.trim()) {
      setNotice("填写输出文件夹的绝对路径，例如 D:\\合并结果");
      return;
    }
    setBusy(true);
    let ok = 0;
    let fail = 0;
    const folder = joinPath.trim().replace(/[\\/]+$/, "");
    for (let index = 0; index < rows.length; index += 1) {
      const merged = mergeJson(document, rows[index]);
      const stamp = (rows[index][fields[0]] || `${index + 1}`).trim();
      const path = `${folder}\\${safeName(title || "合并文档")}-${String(index + 1).padStart(2, "0")}-${safeName(stamp)}.docx`;
      try {
        await exportDocx(path, merged, page);
        ok += 1;
      } catch {
        fail += 1;
      }
    }
    setBusy(false);
    setNotice(`合并完成：成功 ${ok} 份${fail ? `，失败 ${fail} 份` : ""}`);
    onMerged(ok);
  };

  return (
    <aside className="mail-panel" aria-label="邮件合并">
      <header>
        <div>
          <strong>邮件合并</strong>
          <span>{source || "未选择收件人"}</span>
        </div>
        <button className="icon-btn" onClick={onClose} title="关闭">
          <Icon name="x" />
        </button>
      </header>

      <section>
        <div className="mail-step">1 · 选择收件人</div>
        <label className="mail-file">
          <Icon name="folder" />
          <span>{source ? "更换 CSV" : "选择 CSV 收件人"}</span>
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void load(file);
            }}
          />
        </label>
        <p className="mail-hint">CSV 第一行是字段名，例如 姓名,公司,职务。</p>
      </section>

      <section>
        <div className="mail-step">2 · 插入合并域</div>
        {fields.length ? (
          <div className="mail-fields">
            {fields.map((field) => (
              <button key={field} onClick={() => insert(field)} title={`在光标处插入 ${TOKEN(field)}`}>
                «{field}»
              </button>
            ))}
          </div>
        ) : (
          <p className="mail-hint">选择收件人后，这里会列出可插入的字段。</p>
        )}
      </section>

      <section>
        <div className="mail-step">3 · 预览结果</div>
        {rows.length ? (
          <>
            <div className="mail-pager">
              <button onClick={() => setActive((value) => Math.max(0, value - 1))} disabled={active <= 0}>上一条</button>
              <span>{active + 1} / {rows.length}</span>
              <button onClick={() => setActive((value) => Math.min(rows.length - 1, value + 1))} disabled={active >= rows.length - 1}>下一条</button>
            </div>
            <p className="mail-preview">{preview || "（文档为空）"}</p>
          </>
        ) : (
          <p className="mail-hint">还没有可预览的记录。</p>
        )}
      </section>

      <section>
        <div className="mail-step">4 · 完成并合并</div>
        <input
          className="mail-input"
          value={joinPath}
          placeholder="输出文件夹绝对路径，如 D:\\合并结果"
          onChange={(event) => setJoinPath(event.target.value)}
        />
        <button className="mail-merge-btn" onClick={() => void merge()} disabled={busy || !rows.length}>
          {busy ? "正在导出…" : `合并为 ${rows.length || 0} 份 docx`}
        </button>
        <p className="mail-hint">每行收件人生成一份标准 .docx，字段按当前文档内容替换。</p>
      </section>

      {notice ? <div className="mail-notice">{notice}</div> : null}
    </aside>
  );
}
