import { useMemo, useState } from "react";
import { Icon } from "./Icons";

export type OutlineItem = {
  ordinal: number;
  level: number;
  text: string;
};

type Props = {
  items: OutlineItem[];
  active: number | null;
  onJump: (ordinal: number) => void;
  onClose: () => void;
};

type TreeItem = OutlineItem & { childCount: number };

function buildTree(items: OutlineItem[]): TreeItem[] {
  const stack: { level: number; index: number }[] = [];
  const childCount = new Array(items.length).fill(0);
  items.forEach((item, index) => {
    while (stack.length > 0 && stack[stack.length - 1].level >= item.level) stack.pop();
    if (stack.length > 0) childCount[stack[stack.length - 1].index] += 1;
    stack.push({ level: item.level, index });
  });
  return items.map((item, index) => ({ ...item, childCount: childCount[index] }));
}

export function OutlinePane({ items, active, onJump, onClose }: Props) {
  const [collapsed, setCollapsed] = useState<Set<number>>(() => new Set());

  const tree = useMemo(() => buildTree(items), [items]);

  const parentOf = useMemo(() => {
    const map = new Map<number, number>();
    const stack: { level: number; index: number }[] = [];
    tree.forEach((item, index) => {
      while (stack.length > 0 && stack[stack.length - 1].level >= item.level) stack.pop();
      if (stack.length > 0) map.set(item.ordinal, tree[stack[stack.length - 1].index].ordinal);
      stack.push({ level: item.level, index });
    });
    return map;
  }, [tree]);

  const hidden = useMemo(() => {
    const set = new Set<number>();
    for (const item of tree) {
      let cursor: number | undefined = parentOf.get(item.ordinal);
      while (cursor !== undefined) {
        if (collapsed.has(cursor)) {
          set.add(item.ordinal);
          break;
        }
        cursor = parentOf.get(cursor);
      }
    }
    return set;
  }, [tree, collapsed, parentOf]);

  const toggle = (ordinal: number) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(ordinal)) next.delete(ordinal);
      else next.add(ordinal);
      return next;
    });
  };

  const expandAll = () => setCollapsed(new Set());
  const collapseAll = () => {
    const roots = new Set<number>();
    tree.forEach((item) => {
      if (!parentOf.has(item.ordinal)) roots.add(item.ordinal);
    });
    setCollapsed(roots);
  };

  const empty = items.length === 0;

  return (
    <aside className="outline-pane" aria-label="文档导航">
      <div className="outline-pane-head">
        <strong>导航</strong>
        <div className="outline-pane-tools">
          <button
            type="button"
            className="outline-tool"
            title="全部展开"
            disabled={empty}
            onClick={expandAll}
          >
            展开
          </button>
          <button
            type="button"
            className="outline-tool"
            title="全部折叠"
            disabled={empty}
            onClick={collapseAll}
          >
            折叠
          </button>
          <button type="button" className="outline-close" title="收起导航窗格" onClick={onClose}>
            <Icon name="x" size={15} />
          </button>
        </div>
      </div>
      <div className="outline-pane-body">
        {empty ? (
          <div className="outline-empty">
            <strong>还没有标题</strong>
            <p>把段落设为标题 1–6，这里会自动列出文档大纲，点击即可定位。</p>
          </div>
        ) : (
          <ul className="outline-tree" role="tree">
            {tree.map((item) => {
              if (hidden.has(item.ordinal)) return null;
              const isBranch = item.childCount > 0;
              const isCollapsed = collapsed.has(item.ordinal);
              return (
                <li
                  key={item.ordinal}
                  role="treeitem"
                  aria-level={item.level}
                  aria-expanded={isBranch ? !isCollapsed : undefined}
                  className={`outline-row level-${item.level}${active === item.ordinal ? " active" : ""}`}
                  style={{ paddingLeft: `${8 + (item.level - 1) * 14}px` }}
                  title={item.text}
                  onClick={() => onJump(item.ordinal)}
                >
                  <button
                    type="button"
                    className={`outline-chevron${isBranch ? "" : " leaf"}`}
                    tabIndex={-1}
                    onClick={(event) => {
                      event.stopPropagation();
                      if (isBranch) toggle(item.ordinal);
                    }}
                    aria-label={isCollapsed ? "展开子级" : "折叠子级"}
                  >
                    {isBranch ? <Icon name="chevron" size={13} /> : null}
                  </button>
                  <span className="outline-text">{item.text}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
