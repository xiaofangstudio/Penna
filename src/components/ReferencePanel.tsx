import { useEffect, useState } from "react";
import type { Caption, Footnote } from "../editor/DocReference";
import { Icon } from "./Icons";

type Props = {
  footnotes: Footnote[];
  captions: Caption[];
  selectedText: string;
  onClose: () => void;
  onAddFootnote: (text: string) => boolean;
  onUpdateFootnote: (id: string, text: string) => boolean;
  onDeleteFootnote: (id: string) => boolean;
  onAddCaption: (kind: "图" | "表", text: string) => boolean;
  onRenumber: () => void;
  onInsertCrossRef: (id: string) => boolean;
};

type Tab = "footnote" | "caption";

export function ReferencePanel({
  footnotes,
  captions,
  selectedText,
  onClose,
  onAddFootnote,
  onUpdateFootnote,
  onDeleteFootnote,
  onAddCaption,
  onRenumber,
  onInsertCrossRef,
}: Props) {
  const [tab, setTab] = useState<Tab>("footnote");
  const [draft, setDraft] = useState("");
  const [captionText, setCaptionText] = useState("");
  const [kind, setKind] = useState<"图" | "表">("图");
  const [editing, setEditing] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedText) return;
    if (tab === "footnote") setDraft(selectedText.slice(0, 160));
    else setCaptionText(selectedText.slice(0, 160));
  }, [selectedText, tab]);

  const submitFootnote = () => {
    if (!draft.trim()) return;
    if (editing) {
      if (onUpdateFootnote(editing, draft)) {
        setEditing(null);
        setDraft("");
      }
      return;
    }
    if (onAddFootnote(draft)) setDraft("");
  };

  const submitCaption = () => {
    if (onAddCaption(kind, captionText)) setCaptionText("");
  };

  return (
    <aside className="reference-panel" aria-label="脚注与题注">
      <div className="reference-head">
        <div>
          <strong>引用</strong>
          <span>{footnotes.length} 条脚注 · {captions.length} 条题注</span>
        </div>
        <button onClick={onClose} title="关闭引用面板"><Icon name="x" size={16} /></button>
      </div>
      <div className="reference-tabs">
        <button className={tab === "footnote" ? "active" : ""} onClick={() => { setTab("footnote"); setEditing(null); setDraft(""); }}>
          脚注
        </button>
        <button className={tab === "caption" ? "active" : ""} onClick={() => { setTab("caption"); setEditing(null); }}>
          题注 / 交叉引用
        </button>
      </div>

      {tab === "footnote" ? (
        <>
          <div className="reference-compose">
            <label>
              <span>{editing ? "编辑脚注" : "插入脚注"}</span>
              <textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="脚注内容；有选中文字时会自动带入"
                rows={3}
              />
            </label>
            <div className="reference-actions">
              {editing ? (
                <button className="quiet" onClick={() => { setEditing(null); setDraft(""); }}>取消编辑</button>
              ) : null}
              <button className="primary" onClick={submitFootnote} disabled={!draft.trim()}>
                {editing ? "保存脚注" : "插入到光标"}
              </button>
            </div>
            <small>脚注自动编号；导出 docx 写入 Word 真脚注域（footnotes.xml），Word 里可继续增删并自动重排。</small>
          </div>
          <div className="reference-list">
            {footnotes.length === 0 ? <div className="reference-empty">还没有脚注。把光标放在要标注的位置，写内容后插入。</div> : null}
            {footnotes.map((note, index) => (
              <div className="reference-item" key={note.id}>
                <span className="reference-num">{index + 1}</span>
                <div className="reference-body">
                  <p>{note.text}</p>
                  <div className="reference-meta">脚注 {index + 1}</div>
                </div>
                <div className="reference-item-actions">
                  <button onClick={() => { setEditing(note.id); setDraft(note.text); }}>编辑</button>
                  <button className="danger" onClick={() => onDeleteFootnote(note.id)}>删除</button>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="reference-compose">
            <label>
              <span>插入题注</span>
              <div className="caption-row">
                <select value={kind} onChange={(event) => setKind(event.target.value as "图" | "表")}>
                  <option value="图">图</option>
                  <option value="表">表</option>
                </select>
                <input
                  value={captionText}
                  onChange={(event) => setCaptionText(event.target.value)}
                  placeholder={kind === "图" ? "图片说明" : "表格说明"}
                />
              </div>
            </label>
            <div className="reference-actions">
              <button className="quiet" onClick={onRenumber}>重排编号</button>
              <button className="primary" onClick={submitCaption}>插入题注</button>
            </div>
            <small>题注插入到当前段落之后；交叉引用插入到光标处，编号随题注重排。</small>
          </div>
          <div className="reference-list">
            {captions.length === 0 ? <div className="reference-empty">还没有题注。插入题注后可在这里生成“图 1 / 表 1”交叉引用。</div> : null}
            {captions.map((item) => (
              <div className="reference-item" key={item.id}>
                <span className="reference-num">{item.number}</span>
                <div className="reference-body">
                  <p>{item.kind} {item.number}　{item.text || "（未填说明）"}</p>
                  <div className="reference-meta">{item.id}</div>
                </div>
                <div className="reference-item-actions">
                  <button onClick={() => onInsertCrossRef(item.id)}>插入引用</button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </aside>
  );
}
