import { NodeSelection } from "@tiptap/pm/state";
import type { Node as PMNode } from "@tiptap/pm/model";
import type { Editor } from "@tiptap/core";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icons";
import { bakeImageTransform } from "../editor/imageTransform";

type Popover = "color" | "highlight" | "table" | "link" | "image" | null;

const TEXT_COLORS = [
  { value: "#222733", label: "墨黑" },
  { value: "#3b5bdb", label: "靛蓝" },
  { value: "#0e9f6e", label: "翠绿" },
  { value: "#0b7285", label: "湖蓝" },
  { value: "#7048e8", label: "紫罗兰" },
  { value: "#c92a2a", label: "朱红" },
  { value: "#d9480f", label: "橙褐" },
  { value: "#868e96", label: "灰" },
];
const HIGHLIGHTS = [
  { value: "#ffe066", label: "柠黄" },
  { value: "#ffd8a8", label: "杏橙" },
  { value: "#ffdeeb", label: "樱粉" },
  { value: "#d3f9d8", label: "薄荷" },
  { value: "#d0ebff", label: "天蓝" },
  { value: "#e5dbff", label: "淡紫" },
];
const FONT_SIZES = [
  { value: "", label: "默认" },
  { value: "12px", label: "12" },
  { value: "14px", label: "14" },
  { value: "16px", label: "16" },
  { value: "18px", label: "18" },
  { value: "20px", label: "20" },
  { value: "24px", label: "24" },
  { value: "30px", label: "30" },
];
const FONT_FAMILIES = [
  { value: "", label: "字体" },
  { value: "SimSun, 'Songti SC', serif", label: "宋体" },
  { value: "SimHei, 'Heiti SC', sans-serif", label: "黑体" },
  { value: "KaiTi, 'Kaiti SC', serif", label: "楷体" },
  { value: "FangSong, 'FangSong SC', serif", label: "仿宋" },
  { value: "Georgia, 'Times New Roman', serif", label: "西文衬线" },
];

function normalizeHref(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^(https?:|mailto:|tel:)/i.test(trimmed) || trimmed.startsWith("#")) return trimmed;
  return `https://${trimmed}`;
}

export function FormatBar({
  editor,
  revision,
  onImage,
  track = false,
  onTrackFormat,
}: {
  editor: Editor | null;
  revision: number;
  onImage: () => void;
  track?: boolean;
  onTrackFormat?: (patch: { bold?: boolean; color?: string | null; fontFamily?: string | null; fontSize?: string | null }) => void;
}) {
  const [open, setOpen] = useState<Popover>(null);
  const [linkValue, setLinkValue] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);
  const [imageIndex, setImageIndex] = useState<number | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const [imageError, setImageError] = useState("");

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest(".format-bar")) setOpen(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(null);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    if (!editor) return;
    const selection = editor.state.selection;
    if (selection instanceof NodeSelection && selection.node.type.name === "image") {
      let index = -1;
      let count = 0;
      editor.state.doc.descendants((node) => {
        if (node.type.name === "image") {
          if (node === selection.node && index < 0) index = count;
          count += 1;
        }
      });
      if (index >= 0) setImageIndex(index);
    }
  }, [editor, revision]);

  if (!editor) return <div className="format-bar" />;
  void revision;

  const inTable = editor.isActive("table");
  const inImage =
    editor.state.selection instanceof NodeSelection &&
    editor.state.selection.node.type.name === "image";
  const locateImage = () => {
    if (imageIndex == null) return null;
    const images: { node: PMNode; position: number }[] = [];
    editor.state.doc.descendants((node, position) => {
      if (node.type.name === "image") images.push({ node, position });
    });
    return images[imageIndex] ?? null;
  };
  const imageHit = locateImage();
  const imageNode = imageHit?.node ?? null;
  const imageAttrs = imageNode?.type.name === "image" ? imageNode.attrs : {};
  const imageWidth = Number(imageAttrs.width) || 0;
  const imageHeight = Number(imageAttrs.height) || 0;
  const imageRotation = Number(imageAttrs.rotation) || 0;
  const imageFlipH = !!imageAttrs.flipH;
  const imageFlipV = !!imageAttrs.flipV;
  const imageWrap = String(imageAttrs.wrap || "inline");
  const imageBorder = Number(imageAttrs.borderWidth || 0);
  const textWidth = Math.max(1, editor.view.dom.clientWidth);
  const imagePercent = imageWidth ? Math.round((imageWidth / textWidth) * 100) : 0;
  const currentSize = (editor.getAttributes("textStyle").fontSize as string | undefined) ?? "";
  const currentFamily = (editor.getAttributes("textStyle").fontFamily as string | undefined) ?? "";
  const currentColor = (editor.getAttributes("textStyle").color as string | undefined) ?? "";
  const currentHighlight = (editor.getAttributes("highlight").color as string | undefined) ?? "";

  const applyLink = () => {
    const href = normalizeHref(linkValue);
    if (!href) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      setOpen(null);
      return;
    }
    if (editor.state.selection.empty) {
      editor
        .chain()
        .focus()
        .insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] })
        .run();
    } else {
      editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    }
    setOpen(null);
  };

  const updateImageAttrs = (patch: Record<string, unknown>) => {
    const hit = locateImage();
    if (!hit) return;
    editor.view.dispatch(editor.state.tr.setNodeMarkup(hit.position, undefined, { ...hit.node.attrs, ...patch }));
  };

  const setImageWidth = (percent: number) => {
    if (percent === 0) {
      updateImageAttrs({ width: null, height: null });
      return;
    }
    const domImage =
      imageIndex == null ? null : (editor.view.dom.querySelectorAll("img.doc-image")[imageIndex] as HTMLImageElement | null);
    const ratio =
      imageWidth && imageHeight
        ? imageHeight / imageWidth
        : domImage?.naturalWidth
          ? domImage.naturalHeight / domImage.naturalWidth
          : 300 / 520;
    const width = Math.max(80, Math.round((textWidth * percent) / 100));
    const height = Math.max(1, Math.round(width * ratio));
    updateImageAttrs({ width, height });
  };

  const setImageAlign = (align: "left" | "center" | "right") => {
    updateImageAttrs({ align });
  };

  const setImageWrap = (wrap: "inline" | "square" | "topAndBottom") => {
    const align = String(imageAttrs.align || "center");
    if (wrap === "square" && align === "center") {
      updateImageAttrs({ wrap, align: "left" });
    } else {
      updateImageAttrs({ wrap });
    }
  };

  const applyImageTransform = async (rotation: number, flipH: boolean, flipV: boolean) => {
    const hit = locateImage();
    if (!hit || imageBusy) return;
    setImageBusy(true);
    setImageError("");
    try {
      const original = String(imageAttrs.originalSrc || hit.node.attrs.src || "");
      if (!original) throw new Error("图片没有可处理的源数据");
      const baked = await bakeImageTransform(original, rotation, flipH, flipV);
      const baseWidth = imageWidth || Math.min(baked.naturalWidth, textWidth);
      const baseHeight = imageHeight || Math.max(1, Math.round(baseWidth * baked.naturalHeight / baked.naturalWidth));
      const quarter = rotation % 180 !== 0;
      const width = Math.max(80, Math.round(quarter ? baseHeight : baseWidth));
      const height = Math.max(1, Math.round(width * baked.height / baked.width));
      editor.view.dispatch(
        editor.state.tr.setNodeMarkup(hit.position, undefined, {
          ...hit.node.attrs,
          src: baked.src,
          originalSrc: original,
          rotation,
          flipH,
          flipV,
          width,
          height,
        }),
      );
    } catch (error) {
      setImageError(error instanceof Error ? error.message : String(error));
    } finally {
      setImageBusy(false);
    }
  };

  const rotateImage = (delta: number) => {
    void applyImageTransform(((imageRotation + delta) % 360 + 360) % 360, imageFlipH, imageFlipV);
  };

  const tableActions: { label: string; run: () => unknown; danger?: boolean; disabled?: boolean }[] = [
    { label: "上方插行", run: () => editor.chain().focus().addRowBefore().run() },
    { label: "下方插行", run: () => editor.chain().focus().addRowAfter().run() },
    { label: "左侧插列", run: () => editor.chain().focus().addColumnBefore().run() },
    { label: "右侧插列", run: () => editor.chain().focus().addColumnAfter().run() },
    { label: "删除行", run: () => editor.chain().focus().deleteRow().run() },
    { label: "删除列", run: () => editor.chain().focus().deleteColumn().run() },
    {
      label: "合并单元格",
      run: () => editor.chain().focus().mergeCells().run(),
      disabled: !editor.can().mergeCells(),
    },
    {
      label: "拆分单元格",
      run: () => editor.chain().focus().splitCell().run(),
      disabled: !editor.can().splitCell(),
    },
    { label: "切换标题行", run: () => editor.chain().focus().toggleHeaderRow().run() },
    { label: "删除表格", run: () => editor.chain().focus().deleteTable().run(), danger: true },
  ];

  return (
    <div className="format-bar" ref={wrapRef}>
      <div className="format-track">
        <div className="format-group" data-label="字符">
          <button className={`tool-btn ${editor.isActive("bold") ? "active" : ""}`} title="加粗 Ctrl+B" onClick={() => {
            if (track) onTrackFormat?.({ bold: !editor.isActive("bold") });
            else editor.chain().focus().toggleBold().run();
          }}>
            <span className="glyph bold">B</span>
          </button>
          <button className={`tool-btn ${editor.isActive("italic") ? "active" : ""}`} title="斜体 Ctrl+I" onClick={() => editor.chain().focus().toggleItalic().run()}>
            <span className="glyph italic">I</span>
          </button>
          <button className={`tool-btn ${editor.isActive("underline") ? "active" : ""}`} title="下划线 Ctrl+U" onClick={() => editor.chain().focus().toggleUnderline().run()}>
            <span className="glyph underline">U</span>
          </button>
          <button className={`tool-btn ${editor.isActive("strike") ? "active" : ""}`} title="删除线" onClick={() => editor.chain().focus().toggleStrike().run()}>
            <span className="glyph strike">S</span>
          </button>
          <button className={`tool-btn ${editor.isActive("code") ? "active" : ""}`} title="行内代码" onClick={() => editor.chain().focus().toggleCode().run()}>
            <Icon name="code" size={17} />
          </button>
        </div>

        <span className="format-sep" />

        <div className="format-group" data-label="字号">
          <select
            className="fmt-select size"
            title="字号"
            value={currentSize}
            onChange={(event) => {
              if (track) onTrackFormat?.({ fontSize: event.target.value || null });
              else editor.chain().focus().setFontSize(event.target.value || null).run();
            }}
          >
            {FONT_SIZES.map((item) => (
              <option key={item.label} value={item.value}>{item.label}</option>
            ))}
          </select>
          <select
            className="fmt-select family"
            title="字体"
            value={FONT_FAMILIES.some((item) => item.value === currentFamily) ? currentFamily : ""}
            onChange={(event) => {
              if (track) onTrackFormat?.({ fontFamily: event.target.value || null });
              else editor.chain().focus().setFontFamily(event.target.value || null).run();
            }}
          >
            {FONT_FAMILIES.map((item) => (
              <option key={item.label} value={item.value}>{item.label}</option>
            ))}
          </select>
        </div>

        <span className="format-sep" />

        <div className="format-group" data-label="对齐">
          <button className={`tool-btn ${editor.isActive({ textAlign: "left" }) ? "active" : ""}`} title="左对齐" onClick={() => editor.chain().focus().setTextAlign("left").run()}>
            <Icon name="align-left" size={17} />
          </button>
          <button className={`tool-btn ${editor.isActive({ textAlign: "center" }) ? "active" : ""}`} title="居中" onClick={() => editor.chain().focus().setTextAlign("center").run()}>
            <Icon name="align-center" size={17} />
          </button>
          <button className={`tool-btn ${editor.isActive({ textAlign: "right" }) ? "active" : ""}`} title="右对齐" onClick={() => editor.chain().focus().setTextAlign("right").run()}>
            <Icon name="align-right" size={17} />
          </button>
          <button className={`tool-btn ${editor.isActive({ textAlign: "justify" }) ? "active" : ""}`} title="两端对齐" onClick={() => editor.chain().focus().setTextAlign("justify").run()}>
            <Icon name="align-justify" size={17} />
          </button>
        </div>

        <span className="format-sep" />

        <div className="format-group" data-label="文字效果">
          <div className="fmt-anchor">
            <button className={`tool-btn ${currentColor ? "active" : ""}`} title="文字颜色" onClick={() => setOpen(open === "color" ? null : "color")}>
              <Icon name="palette" size={17} />
              {currentColor ? <i className="color-dot" style={{ background: currentColor }} /> : null}
            </button>
            {open === "color" ? (
              <div className="fmt-popover palette-pop">
                <div className="fmt-pop-title">文字颜色</div>
                <div className="swatch-grid">
                  {TEXT_COLORS.map((color) => (
                    <button
                      key={color.value}
                      className={`swatch ${currentColor === color.value ? "active" : ""}`}
                      title={color.label}
                      style={{ background: color.value }}
                      onClick={() => {
                        if (track) onTrackFormat?.({ color: color.value });
                        else editor.chain().focus().setColor(color.value).run();
                        setOpen(null);
                      }}
                    />
                  ))}
                </div>
                <button className="pop-clear" onClick={() => { if (track) onTrackFormat?.({ color: null }); else editor.chain().focus().unsetColor().run(); setOpen(null); }}>恢复默认颜色</button>
              </div>
            ) : null}
          </div>

          <div className="fmt-anchor">
            <button className={`tool-btn ${currentHighlight ? "active" : ""}`} title="高亮背景" onClick={() => setOpen(open === "highlight" ? null : "highlight")}>
              <Icon name="highlight" size={17} />
              {currentHighlight ? <i className="color-dot" style={{ background: currentHighlight }} /> : null}
            </button>
            {open === "highlight" ? (
              <div className="fmt-popover palette-pop">
                <div className="fmt-pop-title">高亮背景</div>
                <div className="swatch-grid">
                  {HIGHLIGHTS.map((color) => (
                    <button
                      key={color.value}
                      className={`swatch soft ${currentHighlight === color.value ? "active" : ""}`}
                      title={color.label}
                      style={{ background: color.value }}
                      onClick={() => {
                        editor.chain().focus().setHighlight({ color: color.value }).run();
                        setOpen(null);
                      }}
                    />
                  ))}
                </div>
                <button className="pop-clear" onClick={() => { editor.chain().focus().unsetHighlight().run(); setOpen(null); }}>清除高亮</button>
              </div>
            ) : null}
          </div>

          <button className={`tool-btn ${editor.isActive("superscript") ? "active" : ""}`} title="上标" onClick={() => editor.chain().focus().toggleSuperscript().run()}>
            <span className="glyph sup">X<sup>2</sup></span>
          </button>
          <button className={`tool-btn ${editor.isActive("subscript") ? "active" : ""}`} title="下标" onClick={() => editor.chain().focus().toggleSubscript().run()}>
            <span className="glyph sub">X<sub>2</sub></span>
          </button>
          <div className="fmt-anchor">
            <button className={`tool-btn ${editor.isActive("link") ? "active" : ""}`} title="链接" onClick={() => { setLinkValue(editor.getAttributes("link").href ?? ""); setOpen(open === "link" ? null : "link"); }}>
              <Icon name="link" size={17} />
            </button>
            {open === "link" ? (
              <div className="fmt-popover link-pop">
                <div className="fmt-pop-title">插入链接</div>
                <input
                  className="fmt-input"
                  placeholder="https:// 或邮箱地址"
                  value={linkValue}
                  autoFocus
                  onChange={(event) => setLinkValue(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") { event.preventDefault(); applyLink(); }
                  }}
                />
                <div className="link-actions">
                  <button className="pop-clear" onClick={() => { editor.chain().focus().extendMarkRange("link").unsetLink().run(); setOpen(null); }}>移除链接</button>
                  <button className="pop-confirm" onClick={applyLink}>应用</button>
                </div>
              </div>
            ) : null}
          </div>
          <button className="tool-btn" title="清除格式" onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}>
            <Icon name="eraser" size={17} />
          </button>
        </div>

        <span className="format-sep" />

        <div className="format-group" data-label="列表">
          <button className={`tool-btn ${editor.isActive("bulletList") ? "active" : ""}`} title="无序列表" onClick={() => editor.chain().focus().toggleBulletList().run()}>
            <Icon name="list" size={17} />
          </button>
          <button className={`tool-btn ${editor.isActive("orderedList") ? "active" : ""}`} title="有序列表" onClick={() => editor.chain().focus().toggleOrderedList().run()}>
            <Icon name="ordered" size={17} />
          </button>
          <button className={`tool-btn ${editor.isActive("blockquote") ? "active" : ""}`} title="引用" onClick={() => editor.chain().focus().toggleBlockquote().run()}>
            <Icon name="quote" size={17} />
          </button>
          <button className={`tool-btn ${editor.isActive("codeBlock") ? "active" : ""}`} title="代码块" onClick={() => editor.chain().focus().toggleCodeBlock().run()}>
            <Icon name="code" size={17} />
          </button>
        </div>

        <span className="format-sep" />

        <div className="format-group" data-label="对象">
          <div className="fmt-anchor">
            <button className={`tool-btn ${inTable ? "active" : ""}`} title="表格" onClick={() => setOpen(open === "table" ? null : "table")}>
              <Icon name="table" size={17} />
            </button>
            {open === "table" ? (
              <div className="fmt-popover table-pop">
                <div className="fmt-pop-title">{inTable ? "表格操作" : "在光标处插入表格"}</div>
                {inTable ? (
                  <div className="table-action-grid">
                    {tableActions.map((action) => (
                      <button key={action.label} className={`table-action ${action.danger ? "danger" : ""}`} disabled={action.disabled} onClick={() => { action.run(); setOpen(null); }}>
                        {action.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <>
                    <div className="insert-grid">
                      {[1, 2, 3, 4].map((rows) =>
                        [1, 2, 3, 4].map((cols) => (
                          <button
                            key={`${rows}-${cols}`}
                            className="insert-cell"
                            title={`${rows} 行 × ${cols} 列`}
                            onClick={() => { editor.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run(); setOpen(null); }}
                          >
                            <span>{rows}×{cols}</span>
                          </button>
                        )),
                      )}
                    </div>
                    <button className="pop-confirm wide" onClick={() => { editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(); setOpen(null); }}>插入 3×3 表格</button>
                  </>
                )}
              </div>
            ) : null}
          </div>
          <div className="fmt-anchor">
            <button
              className={`tool-btn ${inImage || open === "image" ? "active" : ""}`}
              title={inImage || open === "image" ? "图片设置" : "插入图片"}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                if (inImage) {
                  setOpen(open === "image" ? null : "image");
                } else if (open === "image") {
                  setOpen(null);
                } else {
                  onImage();
                }
              }}
            >
              <Icon name="image" size={17} />
            </button>
            {open === "image" && imageNode?.type.name === "image" ? (
              <div className="fmt-popover image-pop">
                <div className="fmt-pop-title">图片设置</div>
                <div className="image-meta">
                  <span>{imageWidth ? `宽 ${imageWidth}px` : "原始尺寸"}</span>
                  <span>版心 {textWidth}px</span>
                </div>
                <div className="image-size-grid">
                  {[
                    { label: "25%", value: 25 },
                    { label: "50%", value: 50 },
                    { label: "75%", value: 75 },
                    { label: "100%", value: 100 },
                    { label: "原始", value: 0 },
                  ].map((item) => (
                    <button
                      key={item.value}
                      className={`image-size ${Math.abs(imagePercent - item.value) <= 2 ? "active" : ""}`}
                      onClick={() => setImageWidth(item.value)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <div className="fmt-pop-title image-align-title">对齐</div>
                <div className="align-toggle" role="group" aria-label="图片对齐">
                  {(["left", "center", "right"] as const).map((align) => (
                    <button
                      key={align}
                      className={(imageAttrs.align ?? "center") === align ? "active" : ""}
                      onClick={() => setImageAlign(align)}
                    >
                      {align === "left" ? "左" : align === "center" ? "中" : "右"}
                    </button>
                  ))}
                </div>
                <div className="fmt-pop-title image-align-title">环绕方式</div>
                <div className="align-toggle" role="group" aria-label="图片环绕方式">
                  <button className={imageWrap === "inline" ? "active" : ""} onClick={() => setImageWrap("inline")}>
                    嵌入型
                  </button>
                  <button className={imageWrap === "square" ? "active" : ""} onClick={() => setImageWrap("square")}>
                    四周环绕
                  </button>
                  <button className={imageWrap === "topAndBottom" ? "active" : ""} onClick={() => setImageWrap("topAndBottom")}>
                    上下型
                  </button>
                </div>
                {imageWrap === "square" ? <div className="image-hint">环绕方向跟随下方左 / 右对齐，导出 docx 保留浮动</div> : null}
                {imageWrap === "topAndBottom" ? <div className="image-hint">图片独占行、居中，正文只在图片上方和下方排列</div> : null}
                <div className="fmt-pop-title image-align-title">边框</div>
                <div className="align-toggle image-border" role="group" aria-label="图片边框">
                  <button className={imageBorder === 0 ? "active" : ""} onClick={() => updateImageAttrs({ borderWidth: 0 })}>无</button>
                  <button className={imageBorder === 1 ? "active" : ""} onClick={() => updateImageAttrs({ borderWidth: 1 })}>细</button>
                  <button className={imageBorder === 3 ? "active" : ""} onClick={() => updateImageAttrs({ borderWidth: 3 })}>粗</button>
                </div>
                <div className="fmt-pop-title image-align-title">旋转与翻转</div>
                <div className="align-toggle image-transform" role="group" aria-label="图片旋转与翻转">
                  <button onClick={() => rotateImage(-90)} disabled={imageBusy} title="逆时针旋转 90°">
                    ↺
                  </button>
                  <button onClick={() => rotateImage(90)} disabled={imageBusy} title="顺时针旋转 90°">
                    ↻
                  </button>
                  <button
                    className={imageFlipH ? "active" : ""}
                    onClick={() => void applyImageTransform(imageRotation, !imageFlipH, imageFlipV)}
                    disabled={imageBusy}
                    title="水平翻转"
                  >
                    ⇋
                  </button>
                  <button
                    className={imageFlipV ? "active" : ""}
                    onClick={() => void applyImageTransform(imageRotation, imageFlipH, !imageFlipV)}
                    disabled={imageBusy}
                    title="垂直翻转"
                  >
                    ⇵
                  </button>
                  <button
                    onClick={() => void applyImageTransform(0, false, false)}
                    disabled={imageBusy || (!imageRotation && !imageFlipH && !imageFlipV)}
                    title="还原为原图方向"
                  >
                    还原
                  </button>
                </div>
                {imageBusy ? <div className="image-hint">正在烘焙图片…</div> : null}
                {imageError ? <div className="image-hint image-error">{imageError}</div> : null}
                <div className="image-hint">旋转和翻转会写进像素，导出的 Word 与屏幕一致。</div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

