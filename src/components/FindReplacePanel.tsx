import { useEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import { Icon } from "./Icons";
import { clearSearchHighlights, findMatches, scrollToSearchHit, setSearchHighlights, type SearchHit } from "../editor/search";

type Props = { editor: Editor | null; onClose: () => void };

export function FindReplacePanel({ editor, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [ignoreWidth, setIgnoreWidth] = useState(true);
  const [wholeWord, setWholeWord] = useState(false);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(-1);
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!editor) return;
    const onUpdate = () => setVersion((value) => value + 1);
    editor.on("update", onUpdate);
    return () => {
      editor.off("update", onUpdate);
    };
  }, [editor]);

  useEffect(() => {
    if (!editor || editor.isDestroyed) {
      setHits([]);
      setActive(-1);
      return;
    }
    const found = query ? findMatches(editor.state.doc, query, { ignoreWidth, wholeWord }) : [];
    setHits(found);
    setActive(-1);
  }, [editor, query, ignoreWidth, wholeWord, version]);

  useEffect(() => {
    setNotice("");
  }, [query, ignoreWidth, wholeWord]);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    setSearchHighlights(editor, hits, active);
    return () => {
      if (!editor.isDestroyed) clearSearchHighlights(editor);
    };
  }, [editor, hits, active]);

  const counter = useMemo(() => {
    if (!query) return "输入查找内容";
    if (!hits.length) return "未找到";
    if (active < 0) return `找到 ${hits.length} 处`;
    return `第 ${active + 1} / ${hits.length} 处`;
  }, [query, hits, active]);

  const jump = (direction: 1 | -1) => {
    if (!editor || editor.isDestroyed || !hits.length) {
      if (query) setNotice("未找到匹配内容");
      return;
    }
    const next = active < 0 ? (direction > 0 ? 0 : hits.length - 1) : (active + direction + hits.length) % hits.length;
    setActive(next);
    setNotice("");
    scrollToSearchHit(editor, hits[next]);
  };

  const replaceCurrent = () => {
    if (!editor || editor.isDestroyed) return;
    if (!hits.length) {
      setNotice(query ? "未找到匹配内容" : "先输入查找内容");
      return;
    }
    const index = active >= 0 ? active : 0;
    const hit = hits[index];
    editor.view.dispatch(editor.state.tr.insertText(replacement, hit.from, hit.to));
    setNotice(`已替换 1 处，原文“${query}”`);
  };

  const replaceAll = () => {
    if (!editor || editor.isDestroyed) return;
    if (!hits.length) {
      setNotice(query ? "未找到匹配内容" : "先输入查找内容");
      return;
    }
    const count = hits.length;
    let transaction = editor.state.tr;
    for (let index = hits.length - 1; index >= 0; index -= 1) {
      transaction = transaction.insertText(replacement, hits[index].from, hits[index].to);
    }
    editor.view.dispatch(transaction);
    setNotice(`已替换 ${count} 处`);
  };

  return (
    <div
      className="find-panel"
      role="dialog"
      aria-label="查找替换"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div className="find-head">
        <strong>查找替换</strong>
        <span className="find-count" data-total={hits.length} data-active={active + 1}>
          {counter}
        </span>
        <button className="icon-btn find-close" onClick={onClose} title="关闭查找">
          <Icon name="x" size={16} />
        </button>
      </div>

      <label className="find-field">
        <Icon name="search" size={16} />
        <input
          ref={inputRef}
          className="find-input"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              jump(event.shiftKey ? -1 : 1);
            }
          }}
          placeholder="查找内容"
          aria-label="查找内容"
        />
      </label>

      <label className="find-field find-replace-field">
        <span className="find-field-pad" aria-hidden="true" />
        <input
          className="find-replace-input"
          value={replacement}
          onChange={(event) => setReplacement(event.target.value)}
          placeholder="替换为（可留空删除）"
          aria-label="替换内容"
        />
      </label>

      <div className="find-options">
        <label className="find-toggle">
          <input
            id="find-width"
            type="checkbox"
            checked={ignoreWidth}
            onChange={(event) => {
              setIgnoreWidth(event.target.checked);
              inputRef.current?.focus();
            }}
          />
          <span>全半角</span>
        </label>
        <label className="find-toggle">
          <input
            id="find-whole"
            type="checkbox"
            checked={wholeWord}
            onChange={(event) => {
              setWholeWord(event.target.checked);
              inputRef.current?.focus();
            }}
          />
          <span>全字匹配</span>
        </label>
        <span className="find-spacer" />
        <button className="find-btn" onClick={() => jump(-1)} title="上一个" disabled={!hits.length}>
          上一个
        </button>
        <button className="find-btn" onClick={() => jump(1)} title="下一个" disabled={!hits.length}>
          下一个
        </button>
      </div>

      <div className="find-actions">
        <button className="find-btn" onClick={replaceCurrent} disabled={!hits.length} title="替换当前">
          替换
        </button>
        <button className="find-btn find-btn-primary" onClick={replaceAll} disabled={!hits.length} title="全部替换">
          全部替换
        </button>
        <span className="find-hint">Enter 下一个 · Shift+Enter 上一个</span>
      </div>

      {notice ? <div className="find-notice">{notice}</div> : null}
    </div>
  );
}
