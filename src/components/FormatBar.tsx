import { NodeSelection } from "@tiptap/pm/state";
import type { Node as PMNode } from "@tiptap/pm/model";
import type { Editor } from "@tiptap/core";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icons";
import { bakeImageTransform } from "../editor/imageTransform";
import { imageFileToDataUrl } from "../editor/imageFile";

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
const IMAGE_BORDER_COLORS = [
  { value: "#2A1E14", label: "墨黑" },
  { value: "#1F4E79", label: "靛蓝" },
  { value: "#0E7C6B", label: "青绿" },
  { value: "#B03A2E", label: "砖红" },
  { value: "#A67C00", label: "赭金" },
  { value: "#7A8394", label: "石墨" },
];
const IMAGE_CROP_RATIOS = [
  { label: "1:1", w: 1, h: 1 },
  { label: "4:3", w: 4, h: 3 },
  { label: "3:2", w: 3, h: 2 },
  { label: "16:9", w: 16, h: 9 },
  { label: "3:4", w: 3, h: 4 },
  { label: "9:16", w: 9, h: 16 },
];

function loadImageElement(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("图片解码失败"));
    image.src = src;
  });
}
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
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const [cropOpen, setCropOpen] = useState(false);
  const [imagePaneOpen, setImagePaneOpen] = useState(false);
  const [cropRatio, setCropRatio] = useState(IMAGE_CROP_RATIOS[0]);
  const [cropAnchor, setCropAnchor] = useState({ x: 0.5, y: 0.5 });
  const [cropNatural, setCropNatural] = useState({ width: 0, height: 0 });

  useEffect(() => {
    if (!open) setCropOpen(false);
  }, [open]);

  useEffect(() => {
    if (!imagePaneOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setImagePaneOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [imagePaneOpen]);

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
  const docImages: { node: PMNode; position: number; index: number }[] = [];
  editor.state.doc.descendants((node, position) => {
    if (node.type.name === "image") docImages.push({ node, position, index: docImages.length });
  });
  const selectDocumentImage = (position: number, index: number) => {
    editor.chain().focus().setNodeSelection(position).scrollIntoView().run();
    setImageIndex(index);
  };
  const imageWidth = Number(imageAttrs.width) || 0;
  const imageHeight = Number(imageAttrs.height) || 0;
  const imageRotation = Number(imageAttrs.rotation) || 0;
  const imageAngle = Math.max(-180, Math.min(180, Number(imageAttrs.angle ?? 0)));
  const imageFlipH = !!imageAttrs.flipH;
  const imageFlipV = !!imageAttrs.flipV;
  const imageWrap = String(imageAttrs.wrap || "inline");
  const imageBorder = Number(imageAttrs.borderWidth || 0);
  const imageBorderStyle = String(imageAttrs.borderStyle || "solid");
  const imageBorderColor = String(imageAttrs.borderColor || "#2A1E14").toUpperCase();
  const imageShadow = Math.max(0, Math.min(2, Number(imageAttrs.shadow || 0)));
  const imageShadowColor = String(imageAttrs.shadowColor || "#1F262E").toUpperCase();
  const imageRadius = Math.max(0, Math.min(64, Number(imageAttrs.radius || 0)));
  const imageOpacity = Math.max(10, Math.min(100, Number(imageAttrs.opacity ?? 100)));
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
    const ratio = imageRatio();
    const width = Math.max(80, Math.round((textWidth * percent) / 100));
    const height = Math.max(1, Math.round(width * ratio));
    updateImageAttrs({ width, height });
  };

  const imageRatio = () => {
    if (imageWidth && imageHeight) return imageHeight / imageWidth;
    const domImage =
      imageIndex == null ? null : (editor.view.dom.querySelectorAll("img.doc-image")[imageIndex] as HTMLImageElement | null);
    if (domImage?.naturalWidth) return domImage.naturalHeight / domImage.naturalWidth;
    return 300 / 520;
  };

  const setImageDimension = (side: "width" | "height", raw: string) => {
    const value = Math.round(Number(raw));
    if (!Number.isFinite(value) || value <= 0) return;
    const ratio = imageRatio();
    if (side === "width") {
      const width = Math.max(16, Math.min(Math.round(textWidth * 2), value));
      const height = Math.max(1, Math.round(width * ratio));
      updateImageAttrs({ width, height });
    } else {
      const height = Math.max(16, Math.min(4000, value));
      const width = Math.max(1, Math.round(height / ratio));
      updateImageAttrs({ width, height });
    }
  };

  const setImageAlign = (align: "left" | "center" | "right") => {
    updateImageAttrs({ align });
  };

  const replaceImage = async (file: File | null) => {
    if (!file || imageBusy) return;
    setImageBusy(true);
    setImageError("");
    try {
      const picked = await imageFileToDataUrl(file);
      const hit = locateImage();
      if (!hit) throw new Error("图片已不在文档中");
      const ratio = picked.height / Math.max(1, picked.width);
      const width = imageWidth || Math.min(picked.width, textWidth);
      const height = Math.max(1, Math.round(width * ratio));
      editor.view.dispatch(
        editor.state.tr.setNodeMarkup(hit.position, undefined, {
          ...hit.node.attrs,
          src: picked.src,
          originalSrc: null,
          rotation: 0,
          flipH: false,
          flipV: false,
          width,
          height,
        }),
      );
    } catch (error) {
      setImageError(error instanceof Error ? error.message : String(error));
    } finally {
      setImageBusy(false);
      if (replaceInputRef.current) replaceInputRef.current.value = "";
    }
  };

  const removeImage = () => {
    const hit = locateImage();
    if (!hit) return;
    editor.view.dispatch(editor.state.tr.delete(hit.position, hit.position + hit.node.nodeSize));
    setOpen(null);
    setImageIndex(null);
  };

  const openCrop = () => {
    if (!imageNode || imageNode.type.name !== "image") return;
    const domImage =
      imageIndex == null ? null : (editor.view.dom.querySelectorAll("img.doc-image")[imageIndex] as HTMLImageElement | null);
    setCropRatio(IMAGE_CROP_RATIOS[0]);
    setCropAnchor({ x: 0.5, y: 0.5 });
    setCropNatural({
      width: domImage?.naturalWidth || imageWidth || 1,
      height: domImage?.naturalHeight || imageHeight || 1,
    });
    setCropOpen(true);
  };

  const applyCrop = async () => {
    if (imageBusy) return;
    const hit = locateImage();
    if (!hit) return;
    setImageBusy(true);
    setImageError("");
    try {
      const source = await loadImageElement(String(hit.node.attrs.src || ""));
      const sourceWidth = source.naturalWidth || source.width;
      const sourceHeight = source.naturalHeight || source.height;
      if (!sourceWidth || !sourceHeight) throw new Error("图片没有有效尺寸");
      const target = cropRatio.w / cropRatio.h;
      let cropWidth = sourceWidth;
      let cropHeight = sourceHeight;
      if (sourceWidth / sourceHeight > target) {
        cropWidth = sourceHeight * target;
      } else {
        cropHeight = sourceWidth / target;
      }
      const offsetX = (sourceWidth - cropWidth) * cropAnchor.x;
      const offsetY = (sourceHeight - cropHeight) * cropAnchor.y;
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(cropWidth));
      canvas.height = Math.max(1, Math.round(cropHeight));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("无法创建裁剪画布");
      context.drawImage(source, offsetX, offsetY, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);
      const original = String(hit.node.attrs.src || "");
      const mime = original.startsWith("data:image/jpeg") ? "image/jpeg" : "image/png";
      const src = canvas.toDataURL(mime, 0.94);
      const width = imageWidth || Math.min(canvas.width, textWidth);
      const height = Math.max(1, Math.round((width * canvas.height) / canvas.width));
      editor.view.dispatch(
        editor.state.tr.setNodeMarkup(hit.position, undefined, {
          ...hit.node.attrs,
          src,
          originalSrc: null,
          rotation: 0,
          flipH: false,
          flipV: false,
          width,
          height,
        }),
      );
      setCropOpen(false);
    } catch (error) {
      setImageError(error instanceof Error ? error.message : String(error));
    } finally {
      setImageBusy(false);
    }
  };

  const setImageWrap = (wrap: "inline" | "square" | "topAndBottom" | "behind" | "front") => {
    const align = String(imageAttrs.align || "center");
    if (wrap === "square" && align === "center") {
      updateImageAttrs({ wrap, align: "left" });
    } else if (wrap === "behind" || wrap === "front") {
      updateImageAttrs({ wrap, align: "center" });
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
                <div className="fmt-pop-title image-align-title">替代文字</div>
                <input
                  className="image-alt-input"
                  value={String(imageAttrs.alt || "")}
                  maxLength={160}
                  placeholder="替代文字（导出为 Word 图片说明）"
                  aria-label="图片替代文字"
                  onChange={(event) => updateImageAttrs({ alt: event.target.value })}
                />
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
                <div className="image-dimensions">
                  <label className="image-dim-field">
                    <span>宽</span>
                    <input
                      type="number"
                      min={16}
                      max={Math.round(textWidth * 2)}
                      value={imageWidth || ""}
                      placeholder="原始"
                      aria-label="图片宽度像素"
                      onChange={(event) => setImageDimension("width", event.target.value)}
                    />
                  </label>
                  <label className="image-dim-field">
                    <span>高</span>
                    <input
                      type="number"
                      min={16}
                      max={4000}
                      value={imageHeight || ""}
                      placeholder="原始"
                      aria-label="图片高度像素"
                      onChange={(event) => setImageDimension("height", event.target.value)}
                    />
                  </label>
                  <span className="image-size-lock active" title="宽高联动，按原图比例缩放">等比</span>
                </div>
                <div className="image-angle">
                  <span>角度</span>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={5}
                    value={imageAngle}
                    aria-label="图片微调角度"
                    onChange={(event) => updateImageAttrs({ angle: Number(event.target.value) })}
                  />
                  <strong>{imageAngle}°</strong>
                  <button onClick={() => updateImageAttrs({ angle: 0 })} disabled={!imageAngle}>归零</button>
                </div>
                <div className="image-actions">
                  <button
                    className="image-action"
                    onClick={() => replaceInputRef.current?.click()}
                    disabled={imageBusy}
                    title="换一张图，保留宽度、对齐、环绕、边框和透明度"
                  >
                    替换图片
                  </button>
                  <button className="image-action danger" onClick={removeImage} disabled={imageBusy} title="从文档中删除这张图片">
                    删除图片
                  </button>
                  <input
                    ref={replaceInputRef}
                    className="image-replace-input"
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={(event) => void replaceImage(event.target.files?.[0] ?? null)}
                  />
                </div>
                <div className="image-tools-row">
                  <button onClick={openCrop} disabled={imageBusy}>
                    裁剪图片…
                  </button>
                  <button
                    onClick={() => {
                      setOpen(null);
                      setImagePaneOpen(true);
                    }}
                  >
                    选择窗格…
                  </button>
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
                <div className="align-toggle image-layer" role="group" aria-label="图片叠放层次">
                  <button className={imageWrap === "behind" ? "active" : ""} onClick={() => setImageWrap("behind")}>
                    衬于文字下方
                  </button>
                  <button className={imageWrap === "front" ? "active" : ""} onClick={() => setImageWrap("front")}>
                    浮于文字上方
                  </button>
                </div>
                {imageWrap === "square" ? <div className="image-hint">环绕方向跟随下方左 / 右对齐，导出 docx 保留浮动</div> : null}
                {imageWrap === "topAndBottom" ? <div className="image-hint">图片独占行、居中，正文只在图片上方和下方排列</div> : null}
                {imageWrap === "behind" ? <div className="image-hint">图片浮在当前段落位置，正文从图片上层覆盖；导出 docx 写 behindDoc=1 与 wrapNone</div> : null}
                {imageWrap === "front" ? <div className="image-hint">图片浮在当前段落位置并盖住正文；导出 docx 写 behindDoc=0 与 wrapNone</div> : null}
                <div className="fmt-pop-title image-align-title">边框</div>
                <div className="align-toggle image-border" role="group" aria-label="图片边框">
                  <button className={imageBorder === 0 ? "active" : ""} onClick={() => updateImageAttrs({ borderWidth: 0 })}>无</button>
                  <button className={imageBorder === 1 ? "active" : ""} onClick={() => updateImageAttrs({ borderWidth: 1 })}>1px</button>
                  <button className={imageBorder === 2 ? "active" : ""} onClick={() => updateImageAttrs({ borderWidth: 2 })}>2px</button>
                  <button className={imageBorder === 3 ? "active" : ""} onClick={() => updateImageAttrs({ borderWidth: 3 })}>3px</button>
                  <button className={imageBorder === 5 ? "active" : ""} onClick={() => updateImageAttrs({ borderWidth: 5 })}>5px</button>
                </div>
                <div className="align-toggle image-border-style" role="group" aria-label="图片边框线型">
                  {[
                    { label: "实线", value: "solid" },
                    { label: "虚线", value: "dashed" },
                    { label: "点线", value: "dotted" },
                    { label: "双线", value: "double" },
                  ].map((item) => (
                    <button
                      key={item.value}
                      className={imageBorderStyle === item.value ? "active" : ""}
                      onClick={() => updateImageAttrs({
                        borderStyle: item.value,
                        borderWidth: imageBorder || (item.value === "double" ? 3 : 1),
                      })}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <div className="image-colors" role="group" aria-label="图片边框颜色">
                  {IMAGE_BORDER_COLORS.map((color) => (
                    <button
                      key={color.value}
                      className={imageBorderColor === color.value ? "active" : ""}
                      style={{ background: color.value }}
                      title={`边框颜色：${color.label}`}
                      aria-label={`边框颜色：${color.label}`}
                      onClick={() => updateImageAttrs({ borderColor: color.value, borderWidth: imageBorder || 1 })}
                    />
                  ))}
                </div>
                <div className="fmt-pop-title image-align-title">圆角</div>
                <div className="align-toggle image-radius" role="group" aria-label="图片圆角">
                  <button className={imageRadius === 0 ? "active" : ""} onClick={() => updateImageAttrs({ radius: 0 })}>直角</button>
                  <button className={imageRadius === 8 ? "active" : ""} onClick={() => updateImageAttrs({ radius: 8 })}>小圆角</button>
                  <button className={imageRadius === 18 ? "active" : ""} onClick={() => updateImageAttrs({ radius: 18 })}>大圆角</button>
                </div>
                <div className="fmt-pop-title image-align-title">阴影</div>
                <div className="align-toggle image-shadow" role="group" aria-label="图片阴影">
                  <button className={imageShadow === 0 ? "active" : ""} onClick={() => updateImageAttrs({ shadow: 0 })}>无</button>
                  <button className={imageShadow === 1 ? "active" : ""} onClick={() => updateImageAttrs({ shadow: 1 })}>轻</button>
                  <button className={imageShadow === 2 ? "active" : ""} onClick={() => updateImageAttrs({ shadow: 2 })}>重</button>
                </div>
                <div className="image-colors image-shadow-colors" role="group" aria-label="图片阴影颜色">
                  {IMAGE_BORDER_COLORS.map((color) => (
                    <button
                      key={color.value}
                      className={imageShadowColor === color.value ? "active" : ""}
                      style={{ background: color.value }}
                      title={`阴影颜色：${color.label}`}
                      aria-label={`阴影颜色：${color.label}`}
                      onClick={() => updateImageAttrs({ shadowColor: color.value, shadow: imageShadow || 1 })}
                    />
                  ))}
                </div>
                <div className="fmt-pop-title image-align-title">
                  不透明度 <span className="image-opacity-value">{imageOpacity}%</span>
                </div>
                <input
                  className="image-opacity-range"
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={imageOpacity}
                  aria-label="图片不透明度"
                  onChange={(event) => updateImageAttrs({ opacity: Number(event.target.value) })}
                />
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
            {cropOpen && imageNode?.type.name === "image" ? createPortal(
              <div
                className="image-crop-backdrop"
                onMouseDown={(event) => {
                  if (event.target === event.currentTarget) setCropOpen(false);
                }}
              >
                <div className="image-crop-card" role="dialog" aria-label="裁剪图片">
                  <div className="image-crop-head">
                    <strong>裁剪图片</strong>
                    <span>像素级裁剪，应用后可 Ctrl+Z 撤销</span>
                  </div>
                  <div className="image-crop-preview">
                    <div
                      className="image-crop-frame"
                      style={{
                        width: Math.round(Math.min(360, (240 * cropRatio.w) / cropRatio.h)),
                        height: Math.round(Math.min(240, (360 * cropRatio.h) / cropRatio.w)),
                      }}
                    >
                      <img
                        src={String(imageAttrs.src || "")}
                        alt=""
                        style={{ objectPosition: `${cropAnchor.x * 100}% ${cropAnchor.y * 100}%` }}
                        onLoad={(event) => {
                          const image = event.currentTarget;
                          setCropNatural({ width: image.naturalWidth || 1, height: image.naturalHeight || 1 });
                        }}
                      />
                      <div className="image-crop-grid" aria-hidden="true">
                        <i /><i /><i /><i />
                      </div>
                    </div>
                  </div>
                  <div className="image-crop-source">
                    原图 {cropNatural.width} × {cropNatural.height}px ｜ 输出保持当前显示宽度 {imageWidth || "版心"}px
                  </div>
                  <div className="fmt-pop-title image-align-title">裁剪比例</div>
                  <div className="image-crop-ratios">
                    {IMAGE_CROP_RATIOS.map((ratio) => (
                      <button
                        key={ratio.label}
                        className={cropRatio.label === ratio.label ? "active" : ""}
                        onClick={() => setCropRatio(ratio)}
                      >
                        {ratio.label}
                      </button>
                    ))}
                  </div>
                  <div className="fmt-pop-title image-align-title">取景位置</div>
                  <div className="image-crop-anchors" role="group" aria-label="裁剪取景位置">
                    {[0, 0.5, 1].map((y) =>
                      [0, 0.5, 1].map((x) => (
                        <button
                          key={`${x}-${y}`}
                          className={cropAnchor.x === x && cropAnchor.y === y ? "active" : ""}
                          title={`${y === 0 ? "上" : y === 0.5 ? "中" : "下"}${x === 0 ? "左" : x === 0.5 ? "中" : "右"}`}
                          onClick={() => setCropAnchor({ x, y })}
                        >
                          <span style={{ left: `${x * 100}%`, top: `${y * 100}%` }} />
                        </button>
                      )),
                    )}
                  </div>
                  <div className="image-crop-actions">
                    <button onClick={() => setCropOpen(false)} disabled={imageBusy}>取消</button>
                    <button className="primary" onClick={() => void applyCrop()} disabled={imageBusy}>
                      {imageBusy ? "裁剪中…" : "应用裁剪"}
                    </button>
                  </div>
                </div>
              </div>,
              document.body,
            ) : null}
            {imagePaneOpen ? createPortal(
              <aside className="image-pane" aria-label="选择窗格">
                <div className="image-pane-head">
                  <div>
                    <strong>选择窗格</strong>
                    <span>{docImages.length} 张图片</span>
                  </div>
                  <button onClick={() => setImagePaneOpen(false)} title="关闭选择窗格">×</button>
                </div>
                <div className="image-pane-list">
                  {docImages.map((item) => {
                    const wrap = String(item.node.attrs.wrap || "inline");
                    const label =
                      wrap === "behind" ? "衬于文字下方" : wrap === "front" ? "浮于文字上方" : wrap === "square" ? "四周环绕" : wrap === "topAndBottom" ? "上下型" : "嵌入型";
                    return (
                      <button
                        key={`${item.position}-${item.index}`}
                        className={imageIndex === item.index ? "active" : ""}
                        onClick={() => selectDocumentImage(item.position, item.index)}
                      >
                        <img src={String(item.node.attrs.src || "")} alt="" />
                        <span className="image-pane-meta">
                          <b>图片 {item.index + 1}</b>
                          <small>{Number(item.node.attrs.width) || "?"} × {Number(item.node.attrs.height) || "?"} px</small>
                          <small>{label}</small>
                        </span>
                      </button>
                    );
                  })}
                  {docImages.length === 0 ? <div className="image-pane-empty">文档里还没有图片</div> : null}
                </div>
                <div className="image-pane-foot">点选即可选中，衬于文字下方的图片也能直接选中。按 Esc 关闭。</div>
              </aside>,
              document.body,
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

