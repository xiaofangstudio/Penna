import { useEffect, useMemo, useState } from "react";
import {
  STYLE_BASES,
  STYLE_FONTS,
  cloneStyle,
  createStyleId,
  normalizeStyle,
  styleBaseLabel,
  styleDetail,
  type BlockStyle,
} from "../lib/styles";
import { Icon } from "./Icons";

type Props = {
  styles: BlockStyle[];
  selectedId: string | null;
  counts: Record<string, number>;
  onClose: () => void;
  onSelect: (id: string) => void;
  onSave: (style: BlockStyle) => void;
  onUpdate: (style: BlockStyle) => void;
  onApply: (style: BlockStyle) => void;
  onDelete: (id: string) => void;
};

function freshStyle(): BlockStyle {
  return {
    id: createStyleId(),
    name: "新样式",
    base: "body",
    fontFamily: STYLE_FONTS[0].value,
    fontSize: 16,
    color: "#222733",
    bold: false,
    italic: false,
    align: "left",
    lineHeight: 1.7,
    before: 0,
    after: 8,
  };
}

export function StylePanel({ styles, selectedId, counts, onClose, onSelect, onSave, onUpdate, onApply, onDelete }: Props) {
  const selected = useMemo(() => styles.find((item) => item.id === selectedId) ?? null, [styles, selectedId]);
  const [draft, setDraft] = useState<BlockStyle>(() => cloneStyle(selected ?? styles[0] ?? freshStyle()));
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setDraft(cloneStyle(styles.find((item) => item.id === selectedId) ?? styles[0] ?? freshStyle()));
    setError("");
    setConfirmDelete(false);
  }, [selectedId, styles]);

  const edit = <K extends keyof BlockStyle>(key: K, value: BlockStyle[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setError("");
    setConfirmDelete(false);
  };

  const commit = (apply: boolean) => {
    const next = normalizeStyle(draft);
    if (!next.name.trim()) {
      setError("样式名称不能为空");
      return;
    }
    if (styles.some((item) => item.id !== next.id && item.name === next.name)) {
      setError("样式名称已存在");
      return;
    }
    onSave(next);
    if (selected) onUpdate(next);
    if (apply) {
      onApply(next);
      onClose();
    }
  };

  const createNew = () => {
    const base = selected ?? styles[0] ?? freshStyle();
    let name = "新样式";
    let index = 2;
    while (styles.some((item) => item.name === name)) name = `新样式 ${index++}`;
    setDraft(cloneStyle(base, { id: createStyleId(), name }));
    setError("");
    setConfirmDelete(false);
  };

  const isNew = !styles.some((item) => item.id === draft.id);
  const familyLabel = STYLE_FONTS.find((item) => item.value === draft.fontFamily)?.label ?? "字体";

  return (
    <div className="style-panel-scrim" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="style-panel" role="dialog" aria-modal="true" aria-label="样式集">
        <header className="style-panel-head">
          <div>
            <strong>样式集</strong>
            <span>段落样式随文档保存，可套用到正文、标题与表格段落</span>
          </div>
          <button className="style-panel-close" onClick={onClose} title="关闭">
            <Icon name="x" size={16} />
          </button>
        </header>

        <div className="style-panel-body">
          <aside className="style-list">
            <div className="style-list-title">我的样式 <em>{styles.length}</em></div>
            {styles.map((style) => (
              <button
                key={style.id}
                className={`style-list-item ${style.id === draft.id ? "active" : ""}`}
                onClick={() => { onSelect(style.id); setConfirmDelete(false); }}
              >
                <span className="style-list-name">{style.name}</span>
                <span className="style-list-detail">{styleDetail(style)}</span>
                {counts[style.id] ? <span className="style-list-count">{counts[style.id]}</span> : null}
              </button>
            ))}
            <button className="style-list-new" onClick={createNew}>
              <Icon name="plus" size={14} /> 新建样式
            </button>
          </aside>

          <div className="style-form">
            <div className="style-form-title">
              <div>
                <strong>{isNew ? "新建样式" : "编辑样式"}</strong>
                <span>{isNew ? "保存后加入样式集" : `当前文档使用 ${counts[draft.id] ?? 0} 段`}</span>
              </div>
            </div>

            <label className="style-field wide">
              <span>名称</span>
              <input value={draft.name} maxLength={18} onChange={(event) => edit("name", event.target.value)} />
            </label>

            <div className="style-field-row">
              <label className="style-field">
                <span>基于</span>
                <select value={draft.base} onChange={(event) => edit("base", event.target.value as BlockStyle["base"])}>
                  {STYLE_BASES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </select>
              </label>
              <label className="style-field">
                <span>字体</span>
                <select value={draft.fontFamily} onChange={(event) => edit("fontFamily", event.target.value)}>
                  {STYLE_FONTS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </select>
              </label>
              <label className="style-field narrow">
                <span>字号</span>
                <input type="number" min={9} max={48} value={draft.fontSize} onChange={(event) => edit("fontSize", Number(event.target.value) || 16)} />
              </label>
              <label className="style-field narrow">
                <span>颜色</span>
                <span className="style-color">
                  <input type="color" value={draft.color} onChange={(event) => edit("color", event.target.value)} />
                  <input value={draft.color} onChange={(event) => edit("color", event.target.value)} />
                </span>
              </label>
            </div>

            <div className="style-field-row">
              <label className="style-field narrow">
                <span>行高</span>
                <input type="number" min={1} max={3} step={0.05} value={draft.lineHeight} onChange={(event) => edit("lineHeight", Number(event.target.value) || 1.6)} />
              </label>
              <label className="style-field narrow">
                <span>段前</span>
                <input type="number" min={0} max={120} value={draft.before} onChange={(event) => edit("before", Number(event.target.value) || 0)} />
              </label>
              <label className="style-field narrow">
                <span>段后</span>
                <input type="number" min={0} max={120} value={draft.after} onChange={(event) => edit("after", Number(event.target.value) || 0)} />
              </label>
              <div className="style-field">
                <span>对齐</span>
                <div className="style-align" role="group" aria-label="样式对齐">
                  {(["left", "center", "right", "justify"] as const).map((align) => (
                    <button key={align} className={draft.align === align ? "active" : ""} onClick={() => edit("align", align)} title={align}>
                      <Icon name={`align-${align}` as "align-left"} size={15} />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="style-toggles">
              <button className={draft.bold ? "active" : ""} onClick={() => edit("bold", !draft.bold)}><strong>B</strong> 加粗</button>
              <button className={draft.italic ? "active" : ""} onClick={() => edit("italic", !draft.italic)}><em>I</em> 倾斜</button>
              <span className="style-toggle-note">{styleBaseLabel(draft.base)} · {familyLabel}</span>
            </div>

            <div className="style-preview" aria-label="样式预览">
              <span>样式预览</span>
              <p style={{ fontFamily: draft.fontFamily, fontSize: `${Math.min(26, draft.fontSize)}px`, color: draft.color, fontWeight: draft.bold ? 700 : 400, fontStyle: draft.italic ? "italic" : "normal", textAlign: draft.align, lineHeight: draft.lineHeight, margin: `${Math.min(12, draft.before)}px 0 ${Math.min(12, draft.after)}px` }}>
                {draft.name || "未命名样式"}：文字在这里预览。
              </p>
            </div>

            {error ? <div className="style-error">{error}</div> : null}
          </div>
        </div>

        <footer className="style-panel-actions">
          <button
            className={`style-delete ${confirmDelete ? "confirm" : ""}`}
            disabled={isNew}
            onClick={() => {
              if (isNew) return;
              if (!confirmDelete) { setConfirmDelete(true); return; }
              onDelete(draft.id);
              setConfirmDelete(false);
            }}
          >
            {confirmDelete ? "再次点击确认删除" : "删除样式"}
          </button>
          <span className="style-actions-spacer" />
          <button onClick={onClose}>取消</button>
          <button onClick={() => commit(false)}>{isNew ? "保存到样式集" : "保存修改"}</button>
          <button className="style-apply" onClick={() => commit(true)}>应用到选区</button>
        </footer>
      </section>
    </div>
  );
}
