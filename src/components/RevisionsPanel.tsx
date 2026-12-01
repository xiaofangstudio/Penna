import { useState } from "react";
import type { RevisionItem } from "../editor/DocRevision";
import { Icon } from "./Icons";

type Props = {
  items: RevisionItem[];
  author: string;
  onAuthorChange: (name: string) => void;
  onClose: () => void;
  onJump: (id: string) => void;
  onAccept: (id: string) => void;
  onReject: (id: string) => void;
  onAcceptAll: () => void;
  onRejectAll: () => void;
};

function formatDate(iso: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function RevisionsPanel({ items, author, onAuthorChange, onClose, onJump, onAccept, onReject, onAcceptAll, onRejectAll }: Props) {
  const [draftAuthor, setDraftAuthor] = useState(author);
  const insertions = items.filter((item) => item.type === "ins").length;
  const deletions = items.filter((item) => item.type === "del").length;

  return (
    <aside className="comment-panel revision-panel" aria-label="修订">
      <header className="comment-head">
        <div>
          <strong>修订</strong>
          <span>插入 {insertions} · 删除 {deletions} · 共 {items.length} 条</span>
        </div>
        <button className="icon-btn" title="关闭修订" onClick={onClose}>
          <Icon name="x" size={16} />
        </button>
      </header>

      <div className="revision-author">
        <label>作者</label>
        <input
          value={draftAuthor}
          onChange={(event) => setDraftAuthor(event.target.value)}
          onBlur={() => onAuthorChange(draftAuthor)}
          placeholder="默认取系统用户名"
          maxLength={40}
        />
      </div>

      <div className="revision-bulk">
        <button className="btn-primary compact" onClick={onAcceptAll} disabled={items.length === 0}>接受全部</button>
        <button className="btn-quiet compact" onClick={onRejectAll} disabled={items.length === 0}>拒绝全部</button>
      </div>

      <div className="comment-list">
        {items.length === 0 ? (
          <div className="comment-empty">还没有修订。开启修订后，新增与改动会记录在这里。</div>
        ) : (
          items.map((item) => (
            <article key={item.id} className="comment-card" onClick={() => onJump(item.id)}>
              <div className="comment-card-top">
                <span className={`comment-state ${item.type === "ins" ? "resolved" : ""}`}>{item.type === "ins" ? "插入" : "删除"}</span>
                <time>{formatDate(item.date)}</time>
              </div>
              <blockquote>{item.text || "（空）"}</blockquote>
              <p className="revision-author-line">{item.author || "本地用户"}</p>
              <div className="comment-actions" onClick={(event) => event.stopPropagation()}>
                <button onClick={() => onAccept(item.id)}>接受</button>
                <button onClick={() => onReject(item.id)}>拒绝</button>
              </div>
            </article>
          ))
        )}
      </div>
    </aside>
  );
}
