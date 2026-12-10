import { useMemo, useState } from "react";
import { version } from "../../package.json";
import type { RecentDocument } from "../lib/model";
import { formatTime } from "../lib/model";
import { PennaMark } from "./BrandMark";
import { Icon } from "./Icons";

type DraftInfo = { title: string; chars: number; at: number; path: string | null };

type Props = {
  recents: RecentDocument[];
  onNew: () => void;
  onOpen: () => void;
  onOpenRecent: (item: RecentDocument) => void;
  onRemoveRecent: (path: string) => void;
  busy?: boolean;
  error?: string | null;
  draft?: DraftInfo | null;
  onRestoreDraft?: () => void;
  onDiscardDraft?: () => void;
};

function MiniPage({ lines = 5 }: { lines?: number }) {
  return (
    <div className="mini-page" aria-hidden="true">
      <div className="mini-page-fold" />
      {Array.from({ length: lines }).map((_, index) => (
        <span key={index} style={{ width: `${[72, 84, 64, 88, 52, 76][index % 6]}%` }} />
      ))}
    </div>
  );
}

export function Welcome({ recents, onNew, onOpen, onOpenRecent, onRemoveRecent, busy, error, draft, onRestoreDraft, onDiscardDraft }: Props) {
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<"time" | "name">("time");
  const shown = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    const list = recents.filter((item) =>
      keyword ? `${item.title} ${item.path}`.toLowerCase().includes(keyword) : true,
    );
    return order === "name"
      ? list.slice().sort((a, b) => a.title.localeCompare(b.title, "zh-CN"))
      : list;
  }, [recents, query, order]);
  return (
    <div className="welcome" data-phase="welcome">
      <header className="welcome-bar">
        <div className="welcome-brand">
          <PennaMark size={30} />
          <div>
            <strong>Penna</strong>
            <span>文字处理</span>
          </div>
        </div>
        <div className="welcome-bar-right">
          <span className="suite-chip">Papyra · 三之三</span>
          <span className="version-chip">v{version}</span>
        </div>
      </header>

      <main className="welcome-main">
        <section className="welcome-hero">
          <div className="eyebrow"><span /> PAPYRA / 03</div>
          <h1>
            把字写好，
            <br />
            把页排齐。
          </h1>
          <p className="hero-copy">
            段落、表格、页眉页脚、批注——写给对方的文档，从这里开始。纸面是白的，字是黑的，别的都只做点缀。
          </p>

          <div className="hero-actions">
            <button className="btn-primary" onClick={onNew} disabled={busy}>
              <Icon name="plus" />
              <span>新建文档</span>
              <em>Ctrl N</em>
            </button>
            <button className="btn-secondary" onClick={onOpen} disabled={busy}>
              <Icon name="folder" />
              <span>打开文档</span>
            </button>
          </div>

          {error ? <div className="welcome-error">{error}</div> : null}

          <div className="hero-notes">
            <span><i className="note-dot" />A4 纸张 · 自动分页</span>
            <span><i className="note-dot" />本地保存 · 不联网</span>
            <span><i className="note-dot" />docx / txt 标准格式</span>
          </div>

          <div className="hero-foot">
            <span className="hero-line" />
            <p>写在纸上的东西，应该比写在云上的活得久。</p>
          </div>
        </section>

        <section className="recent-panel">
          <div className="recent-head">
            <div>
              <span className="recent-kicker">DESK</span>
              <h2>最近文档</h2>
            </div>
            <div className="recent-head-right">
              {recents.length > 1 && (
                <>
                  <input
                    className="recent-search"
                    value={query}
                    placeholder="搜标题或路径"
                    aria-label="搜索最近文档"
                    onChange={(event) => setQuery(event.target.value)}
                  />
                  <button
                    className={`recent-order${order === "name" ? " on" : ""}`}
                    onClick={() => setOrder(order === "time" ? "name" : "time")}
                    title="切换排序"
                  >
                    {order === "time" ? "按最近" : "按名称"}
                  </button>
                </>
              )}
              <span className="local-badge"><i />仅本机</span>
            </div>
          </div>

          {draft && onRestoreDraft && onDiscardDraft ? (
            <div className="draft-bar">
              <span className="draft-badge">未保存</span>
              <div className="draft-copy">
                <strong>上次编辑还没存下来</strong>
                <span>
                  {draft.title || "未命名文档"} · {draft.chars.toLocaleString()} 字 · {formatTime(draft.at)}
                </span>
              </div>
              <div className="draft-actions">
                <button className="draft-restore" onClick={onRestoreDraft}>继续编辑</button>
                <button className="draft-discard" onClick={onDiscardDraft}>丢弃</button>
              </div>
            </div>
          ) : null}

          {recents.length === 0 ? (
            <button className="recent-empty" onClick={onNew}>
              <div className="empty-paper">
                <MiniPage lines={7} />
                <div className="empty-paper-shadow" />
              </div>
              <div className="empty-copy">
                <h3>还没有最近的文档</h3>
                <p>新建第一份，或者打开一份 <code>.docx</code> / <code>.txt</code>。</p>
                <span className="empty-action">开始写第一页 <Icon name="arrow-right" size={16} /></span>
              </div>
            </button>
          ) : (
            <div className="recent-grid">
              {shown.map((item) => (
                <div key={item.path} className="recent-card-wrap">
                  <div
                    className="recent-card"
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpenRecent(item)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onOpenRecent(item);
                      }
                    }}
                    title={item.path}
                  >
                    <div className="recent-thumb"><MiniPage lines={5} /></div>
                    <div className="recent-meta">
                      <strong>{item.title}</strong>
                      <span>{item.words} 字 · {formatTime(item.updated)}</span>
                    </div>
                    <span className="recent-open"><Icon name="pen" size={16} /></span>
                  </div>
                  <button
                    className="recent-remove"
                    title="从最近文档移除"
                    aria-label={`从最近文档移除 ${item.title}`}
                    onClick={() => onRemoveRecent(item.path)}
                  >
                    ×
                  </button>
                </div>
              ))}
              <button className="recent-new" onClick={onNew}>
                <Icon name="plus" />
                <span>新建空白文档</span>
              </button>
              {shown.length === 0 && (
                <div className="recent-nomatch">
                  没有匹配「{query.trim()}」的文档
                  <button onClick={() => setQuery("")}>清空搜索</button>
                </div>
              )}
            </div>
          )}

          <div className="recent-foot">
            <span><Icon name="clock" size={15} /> {query.trim() ? `${shown.length} / ${recents.length} 份` : "最近 8 份"}</span>
            <span><Icon name="file" size={15} /> .docx / .txt</span>
          </div>
        </section>
      </main>
    </div>
  );
}
