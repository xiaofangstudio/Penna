import { useEffect, useState } from "react";
import type { CommentThread } from "../lib/model";
import { formatTime } from "../lib/model";
import { Icon } from "./Icons";

type Props = {
  comments: CommentThread[];
  selectedText: string;
  activeId: string | null;
  onClose: () => void;
  onAdd: (body: string) => void;
  onSelect: (id: string) => void;
  onReply: (id: string, body: string) => void;
  onResolve: (id: string, resolved: boolean) => void;
  onDelete: (id: string) => void;
};

export function CommentsPanel({ comments, selectedText, activeId, onClose, onAdd, onSelect, onReply, onResolve, onDelete }: Props) {
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const open = comments.filter((item) => !item.resolved).length;

  useEffect(() => {
    if (!activeId) return;
    const target = comments.find((item) => item.id === activeId);
    if (target) setConfirmDelete((current) => (current === activeId ? current : null));
  }, [activeId, comments]);

  const submit = () => {
    const body = draft.trim();
    if (!body || !selectedText) return;
    onAdd(body);
    setDraft("");
  };

  const submitReply = (id: string) => {
    const body = replyDraft.trim();
    if (!body) return;
    onReply(id, body);
    setReplyDraft("");
    setReplyTo(null);
  };

  const sorted = [...comments].sort((left, right) => {
    if (left.resolved !== right.resolved) return left.resolved ? 1 : -1;
    return right.createdAt - left.createdAt;
  });

  return (
    <aside className="comment-panel" aria-label="批注">
      <header className="comment-head">
        <div>
          <strong>批注</strong>
          <span>{open} 条待处理 · 共 {comments.length} 条</span>
        </div>
        <button className="icon-btn" title="关闭批注" onClick={onClose}>
          <Icon name="x" size={16} />
        </button>
      </header>

      <div className={`comment-compose${selectedText ? "" : " disabled"}`}>
        <div className="comment-quote">
          {selectedText ? `“${selectedText.slice(0, 72)}${selectedText.length > 72 ? "…" : ""}”` : "先在纸面上选中一段文字"}
        </div>
        <textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={selectedText ? "写下要提醒对方的话……" : "选中文字后即可写批注"}
          rows={3}
          maxLength={500}
          disabled={!selectedText}
        />
        <div className="comment-compose-foot">
          <span>{draft.trim().length}/500</span>
          <button className="btn-primary compact" onClick={submit} disabled={!selectedText || !draft.trim()}>
            添加批注
          </button>
        </div>
      </div>

      <div className="comment-list">
        {sorted.length === 0 ? (
          <div className="comment-empty">还没有批注。选中文字，写下第一句。</div>
        ) : (
          sorted.map((item) => (
            <article
              key={item.id}
              className={`comment-card${item.id === activeId ? " active" : ""}${item.resolved ? " resolved" : ""}`}
              onClick={() => onSelect(item.id)}
            >
              <div className="comment-card-top">
                <span className={`comment-state${item.resolved ? " resolved" : ""}`}>{item.resolved ? "已解决" : "待处理"}</span>
                <time>{formatTime(item.createdAt)}</time>
              </div>
              <blockquote>{item.quote}</blockquote>
              <p>{item.body}</p>
              {item.replies.length > 0 ? (
                <div className="comment-replies">
                  {item.replies.map((reply) => (
                    <div key={reply.id}>
                      <strong>你</strong>
                      <span>{reply.body}</span>
                      <time>{formatTime(reply.createdAt)}</time>
                    </div>
                  ))}
                </div>
              ) : null}
              <div className="comment-actions" onClick={(event) => event.stopPropagation()}>
                <button onClick={() => { setReplyTo(item.id); setReplyDraft(""); }}>回复</button>
                <button onClick={() => onResolve(item.id, !item.resolved)}>{item.resolved ? "重新打开" : "解决"}</button>
                {confirmDelete === item.id ? (
                  <button className="danger" onClick={() => { setConfirmDelete(null); onDelete(item.id); }}>确认删除</button>
                ) : (
                  <button className="danger" onClick={() => setConfirmDelete(item.id)}>删除</button>
                )}
              </div>
              {replyTo === item.id ? (
                <div className="comment-reply-form" onClick={(event) => event.stopPropagation()}>
                  <textarea value={replyDraft} onChange={(event) => setReplyDraft(event.target.value)} rows={2} maxLength={500} placeholder="回复这条批注……" />
                  <div>
                    <button className="btn-quiet" onClick={() => setReplyTo(null)}>取消</button>
                    <button className="btn-primary compact" onClick={() => submitReply(item.id)} disabled={!replyDraft.trim()}>回复</button>
                  </div>
                </div>
              ) : null}
            </article>
          ))
        )}
      </div>
    </aside>
  );
}
