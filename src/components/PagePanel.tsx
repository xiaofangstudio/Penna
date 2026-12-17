import { useMemo, useState } from "react";
import {
  A4_PAGE,
  FOOTER_TEMPLATE,
  PAPER_PRESETS,
  pageMetrics,
  pageColumnWidthMm,
  type FooterMode,
  type PageNumberAlign,
  type PageSettings,
} from "../lib/model";

type Props = {
  page: PageSettings;
  onApply: (page: PageSettings) => void;
  onClose: () => void;
};

const FOOTER_MODES: { label: string; value: FooterMode }[] = [
  { label: "第 X 页 / 共 Y 页", value: "both" },
  { label: "仅页码", value: "page" },
  { label: "关闭", value: "none" },
];

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function PagePanel({ page, onApply, onClose }: Props) {
  const [paper, setPaper] = useState(page.paper || "A4");
  const [widthMm, setWidthMm] = useState(page.widthMm);
  const [heightMm, setHeightMm] = useState(page.heightMm);
  const [marginTop, setMarginTop] = useState(page.marginTopMm);
  const [marginBottom, setMarginBottom] = useState(page.marginBottomMm);
  const [marginLeft, setMarginLeft] = useState(page.marginLeftMm);
  const [marginRight, setMarginRight] = useState(page.marginRightMm);
  const [header, setHeader] = useState(page.header);
  const [footer, setFooter] = useState(page.footer ?? "");
  const [footerMode, setFooterMode] = useState<FooterMode>(page.footerMode ?? "both");
  const [headerFirst, setHeaderFirst] = useState(page.headerFirst ?? false);
  const [firstHeader, setFirstHeader] = useState(page.firstHeader ?? "");
  const [evenOdd, setEvenOdd] = useState(page.evenOdd ?? false);
  const [evenHeader, setEvenHeader] = useState(page.evenHeader ?? "");
  const [pageNumberAlign, setPageNumberAlign] = useState<PageNumberAlign>(page.pageNumberAlign ?? "center");
  const [showPageNumber, setShowPageNumber] = useState(page.showPageNumber !== false);
  const [showRuler, setShowRuler] = useState(page.showRuler !== false);
  const [columns, setColumns] = useState(Math.min(6, Math.max(1, Math.round(page.columns ?? 1))));
  const [columnGap, setColumnGap] = useState(page.columnGapMm && page.columnGapMm > 0 ? page.columnGapMm : 12.7);
  const [error, setError] = useState("");
  const [customSize, setCustomSize] = useState(
    !PAPER_PRESETS.some(
      (item) =>
        item.name === paper &&
        ((item.widthMm === widthMm && item.heightMm === heightMm) ||
          (item.widthMm === heightMm && item.heightMm === widthMm)),
    ),
  );

  const landscape = widthMm > heightMm;
  const metrics = useMemo(() => pageMetrics({ ...page, widthMm, heightMm, marginTopMm: marginTop, marginBottomMm: marginBottom, marginLeftMm: marginLeft, marginRightMm: marginRight }), [heightMm, marginBottom, marginLeft, marginRight, marginTop, page, widthMm]);

  const choosePaper = (name: string) => {
    if (name === "custom") {
      setCustomSize(true);
      setPaper("自定义");
      return;
    }
    const preset = PAPER_PRESETS.find((item) => item.name === name);
    if (!preset) return;
    setCustomSize(false);
    setPaper(preset.name);
    setWidthMm(landscape ? preset.heightMm : preset.widthMm);
    setHeightMm(landscape ? preset.widthMm : preset.heightMm);
  };

  const setOrientation = (next: "portrait" | "landscape") => {
    if ((next === "landscape") === landscape) return;
    setWidthMm(heightMm);
    setHeightMm(widthMm);
  };

  const apply = () => {
    const left = clamp(Number(marginLeft) || 0, 5, 80);
    const right = clamp(Number(marginRight) || 0, 5, 80);
    const top = clamp(Number(marginTop) || 0, 5, 80);
    const bottom = clamp(Number(marginBottom) || 0, 5, 80);
    if (left + right > 0.8 * widthMm || top + bottom > 0.8 * heightMm) {
      setError("页边距过大，版心不足。");
      return;
    }
    if (!page.paper && !paper) {
      setError("请选择纸张。");
      return;
    }
    onApply({
      ...page,
      paper: customSize ? "自定义" : paper,
      widthMm: Math.round(widthMm * 10) / 10,
      heightMm: Math.round(heightMm * 10) / 10,
      marginTopMm: top,
      marginBottomMm: bottom,
      marginLeftMm: left,
      marginRightMm: right,
      header: header.trim(),
      footer: footerMode === "none" ? "" : footer.trim() || FOOTER_TEMPLATE[footerMode],
      footerMode,
      headerFirst,
      firstHeader: headerFirst ? firstHeader.trim() : "",
      evenOdd,
      evenHeader: evenOdd ? evenHeader.trim() : "",
      pageNumberAlign,
      showPageNumber: footerMode !== "none",
      showRuler,
      columns: Math.min(6, Math.max(1, Math.round(Number(columns) || 1))),
      columnGapMm: Math.round(clamp(Number(columnGap) || 12.7, 2, 40) * 10) / 10,
    });
  };

  return (
    <aside className="page-panel" aria-label="页面设置">
      <div className="page-panel-head">
        <div>
          <strong>页面设置</strong>
          <span>{widthMm} × {heightMm} mm</span>
        </div>
        <button onClick={onClose} title="关闭页面设置">×</button>
      </div>

      <div className="page-panel-section">
        <span className="page-panel-label">纸张</span>
        <div className="paper-row">
          <select value={customSize ? "custom" : paper} onChange={(event) => choosePaper(event.target.value)}>
            {PAPER_PRESETS.map((item) => (
              <option key={item.name} value={item.name}>{item.name} · {item.widthMm} × {item.heightMm}</option>
            ))}
            <option value="custom">自定义</option>
          </select>
          <div className="orientation-toggle" role="group" aria-label="纸张方向">
            <button className={!landscape ? "active" : ""} onClick={() => setOrientation("portrait")} title="纵向">纵</button>
            <button className={landscape ? "active" : ""} onClick={() => setOrientation("landscape")} title="横向">横</button>
          </div>
        </div>
        {customSize ? (
          <div className="size-row">
            <label>宽 <input type="number" min={60} max={600} value={widthMm} onChange={(event) => setWidthMm(Number(event.target.value))} /></label>
            <label>高 <input type="number" min={60} max={600} value={heightMm} onChange={(event) => setHeightMm(Number(event.target.value))} /></label>
          </div>
        ) : null}
      </div>

      <div className="page-panel-section">
        <span className="page-panel-label">页边距 <em>毫米</em></span>
        <div className="margin-grid">
          <label>上 <input type="number" min={5} max={80} value={marginTop} onChange={(event) => setMarginTop(Number(event.target.value))} /></label>
          <label>下 <input type="number" min={5} max={80} value={marginBottom} onChange={(event) => setMarginBottom(Number(event.target.value))} /></label>
          <label>左 <input type="number" min={5} max={80} value={marginLeft} onChange={(event) => setMarginLeft(Number(event.target.value))} /></label>
          <label>右 <input type="number" min={5} max={80} value={marginRight} onChange={(event) => setMarginRight(Number(event.target.value))} /></label>
        </div>
        <div className="content-readout">版心 {Math.max(0, Math.round(metrics.contentWidth))} × {Math.max(0, Math.round(metrics.contentHeight))} px</div>
      </div>

      <div className="page-panel-section">
        <span className="page-panel-label">分栏</span>
        <div className="margin-grid">
          <label>栏数 <input type="number" min={1} max={6} step={1} value={columns} onChange={(event) => setColumns(Number(event.target.value))} /></label>
          <label>栏间距 <input type="number" min={2} max={40} step={0.5} value={columnGap} disabled={columns <= 1} onChange={(event) => setColumnGap(Number(event.target.value))} /></label>
        </div>
        <div className="content-readout">
          {columns > 1 ? `每栏约 ${pageColumnWidthMm({ ...page, widthMm, marginLeftMm: marginLeft, marginRightMm: marginRight, columns, columnGapMm: columnGap }).toFixed(1)} mm 宽` : "单栏排版"}
        </div>
      </div>

      <div className="page-panel-section">
        <span className="page-panel-label">页眉页脚 <em>应用到全部页</em></span>
        <label className="text-line"><span>页眉</span><input value={header} onChange={(event) => setHeader(event.target.value)} placeholder="留空则显示标题" /></label>
        <label className="text-line"><span>页脚</span><input value={footer} disabled={footerMode === "none"} onChange={(event) => setFooter(event.target.value)} placeholder="留空用下方模板，可写 {page} / {pages}" /></label>
        <div className="mode-row" role="group" aria-label="页脚页码模式">
          {FOOTER_MODES.map((item) => (
            <button key={item.value} className={footerMode === item.value ? "active" : ""} onClick={() => setFooterMode(item.value)} title={item.label}>{item.label}</button>
          ))}
        </div>
        <label className="rule-line">
          <span className="rule-check"><input type="checkbox" checked={headerFirst} onChange={(event) => setHeaderFirst(event.target.checked)} /><span>首页不同</span></span>
          <input
            value={firstHeader}
            disabled={!headerFirst}
            onChange={(event) => setFirstHeader(event.target.value)}
            placeholder={headerFirst ? "首页单独显示的页眉" : "勾选后可编辑"}
          />
        </label>
        <label className="rule-line">
          <span className="rule-check"><input type="checkbox" checked={evenOdd} onChange={(event) => setEvenOdd(event.target.checked)} /><span>奇偶页不同</span></span>
          <input
            value={evenHeader}
            disabled={!evenOdd}
            onChange={(event) => setEvenHeader(event.target.value)}
            placeholder={evenOdd ? "偶数页单独显示的页眉" : "勾选后可编辑"}
          />
        </label>
      </div>

      <div className="page-panel-section">
        <span className="page-panel-label">页码</span>
        <div className="page-number-row">
          <label className="switch-line"><input type="checkbox" checked={showPageNumber} onChange={(event) => setShowPageNumber(event.target.checked)} /><span>显示页码</span></label>
          <div className="align-toggle" role="group" aria-label="页码位置">
            {(["left", "center", "right"] as PageNumberAlign[]).map((align) => (
              <button key={align} className={pageNumberAlign === align ? "active" : ""} onClick={() => setPageNumberAlign(align)}>
                {align === "left" ? "左" : align === "center" ? "中" : "右"}
              </button>
            ))}
          </div>
        </div>
        <label className="switch-line"><input type="checkbox" checked={showRuler} onChange={(event) => setShowRuler(event.target.checked)} /><span>显示标尺</span></label>
      </div>

      {error ? <div className="page-panel-error">{error}</div> : null}
      <div className="page-panel-actions">
        <button className="page-reset" onClick={() => {
          setPaper(A4_PAGE.paper);
          setWidthMm(A4_PAGE.widthMm);
          setHeightMm(A4_PAGE.heightMm);
          setMarginTop(A4_PAGE.marginTopMm);
          setMarginBottom(A4_PAGE.marginBottomMm);
          setMarginLeft(A4_PAGE.marginLeftMm);
          setMarginRight(A4_PAGE.marginRightMm);
          setFooterMode("both");
          setHeader("");
          setFooter("");
          setHeaderFirst(false);
          setFirstHeader("");
          setEvenOdd(false);
          setEvenHeader("");
          setCustomSize(false);
          setColumns(1);
          setColumnGap(12.7);
          setError("");
        }}>A4 默认</button>
        <button onClick={onClose}>取消</button>
        <button className="page-primary" onClick={apply}>应用页面</button>
      </div>
    </aside>
  );
}
