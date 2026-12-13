import Image from "@tiptap/extension-image";

const DEFAULT_BORDER_COLOR = "#2A1E14";
const DEFAULT_SHADOW_COLOR = "#1F262E";

function imageColor(value: unknown) {
  const raw = String(value ?? "").trim().replace(/^#/, "");
  return /^[0-9a-fA-F]{6}$/.test(raw) ? `#${raw.toUpperCase()}` : DEFAULT_BORDER_COLOR;
}

function shadowColor(value: unknown) {
  const raw = String(value ?? "").trim().replace(/^#/, "");
  return /^[0-9a-fA-F]{6}$/.test(raw) ? `#${raw.toUpperCase()}` : DEFAULT_SHADOW_COLOR;
}

function borderStyle(value: unknown) {
  const raw = String(value ?? "solid").trim().toLowerCase();
  return raw === "dashed" || raw === "dotted" || raw === "double" ? raw : "solid";
}

function imageShadow(value: unknown, color: unknown) {
  const level = Number(value ?? 0);
  const rgba = hexToRgba(shadowColor(color), level >= 2 ? 0.32 : 0.22);
  if (level >= 2) return `0 10px 28px ${rgba}`;
  if (level >= 1) return `0 4px 12px ${rgba}`;
  return "";
}

function hexToRgba(color: string, alpha: number) {
  const raw = color.replace("#", "");
  const red = Number.parseInt(raw.slice(0, 2), 16);
  const green = Number.parseInt(raw.slice(2, 4), 16);
  const blue = Number.parseInt(raw.slice(4, 6), 16);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

export const DocImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      align: {
        default: "center",
        parseHTML: (element) => element.getAttribute("data-align") || "center",
        renderHTML: (attributes) => ({ "data-align": attributes.align || "center" }),
      },
      wrap: {
        default: "inline",
        parseHTML: (element) => element.getAttribute("data-wrap") || "inline",
        renderHTML: (attributes) => ({ "data-wrap": attributes.wrap || "inline" }),
      },
      posH: {
        default: "column",
        parseHTML: (element) => element.getAttribute("data-pos-h") || "column",
        renderHTML: (attributes) => ({ "data-pos-h": attributes.posH || "column" }),
      },
      posV: {
        default: "paragraph",
        parseHTML: (element) => element.getAttribute("data-pos-v") || "paragraph",
        renderHTML: (attributes) => ({ "data-pos-v": attributes.posV || "paragraph" }),
      },
      offsetX: {
        default: null,
        parseHTML: (element) => {
          const value = element.getAttribute("data-offset-x");
          return value === null ? null : Number(value);
        },
        renderHTML: (attributes) =>
          attributes.offsetX === null || attributes.offsetX === undefined
            ? {}
            : { "data-offset-x": attributes.offsetX },
      },
      offsetY: {
        default: null,
        parseHTML: (element) => {
          const value = element.getAttribute("data-offset-y");
          return value === null ? null : Number(value);
        },
        renderHTML: (attributes) =>
          attributes.offsetY === null || attributes.offsetY === undefined
            ? {}
            : { "data-offset-y": attributes.offsetY },
      },
      borderColor: {
        default: DEFAULT_BORDER_COLOR,
        parseHTML: (element) => imageColor(element.getAttribute("data-border-color")),
        renderHTML: (attributes) => ({ "data-border-color": imageColor(attributes.borderColor) }),
      },
      borderWidth: {
        default: 0,
        parseHTML: (element) => Number(element.getAttribute("data-border-width") || 0),
        renderHTML: (attributes) => {
          const width = Math.max(0, Math.min(24, Number(attributes.borderWidth ?? 0)));
          const radius = Math.max(0, Math.min(64, Number(attributes.radius ?? 0)));
          const style = borderStyle(attributes.borderStyle);
          const styles: string[] = [];
          if (width > 0) {
            styles.push(`outline:${width}px ${style} ${imageColor(attributes.borderColor)}`);
            styles.push("outline-offset:0");
          }
          const shadow = imageShadow(attributes.shadow, attributes.shadowColor);
          if (shadow) styles.push(`box-shadow:${shadow}`);
          styles.push(`border-radius:${radius}px`);
          return {
            "data-border-width": width || undefined,
            "data-border-style": width > 0 ? style : undefined,
            style: styles.join(";"),
          };
        },
      },
      borderStyle: {
        default: "solid",
        parseHTML: (element) => borderStyle(element.getAttribute("data-border-style")),
        renderHTML: (attributes) => ({ "data-border-style": borderStyle(attributes.borderStyle) }),
      },
      radius: {
        default: 0,
        parseHTML: (element) => Number(element.getAttribute("data-radius") || 0),
        renderHTML: (attributes) => {
          const value = Math.max(0, Math.min(64, Number(attributes.radius ?? 0)));
          return { "data-radius": value || undefined };
        },
      },
      shadow: {
        default: 0,
        parseHTML: (element) => Number(element.getAttribute("data-shadow") || 0),
        renderHTML: (attributes) => ({ "data-shadow": Math.max(0, Math.min(2, Number(attributes.shadow ?? 0))) }),
      },
      shadowColor: {
        default: DEFAULT_SHADOW_COLOR,
        parseHTML: (element) => shadowColor(element.getAttribute("data-shadow-color")),
        renderHTML: (attributes) => ({ "data-shadow-color": shadowColor(attributes.shadowColor) }),
      },
      opacity: {
        default: 100,
        parseHTML: (element) => Number(element.getAttribute("data-opacity") || 100),
        renderHTML: (attributes) => {
          const value = Math.max(10, Math.min(100, Number(attributes.opacity ?? 100)));
          return value < 100 ? { "data-opacity": value, style: `opacity:${value / 100}` } : {};
        },
      },
      width: {
        default: null,
        parseHTML: (element) => {
          const value = element.getAttribute("width");
          return value ? Number(value) : null;
        },
        renderHTML: (attributes) => (attributes.width ? { width: attributes.width } : {}),
      },
      height: {
        default: null,
        parseHTML: (element) => {
          const value = element.getAttribute("height");
          return value ? Number(value) : null;
        },
        renderHTML: (attributes) => (attributes.height ? { height: attributes.height } : {}),
      },
      rotation: {
        default: 0,
        parseHTML: (element) => Number(element.getAttribute("data-rotation") || 0),
        renderHTML: (attributes) => ({ "data-rotation": attributes.rotation || 0 }),
      },
      angle: {
        default: 0,
        parseHTML: (element) => Number(element.getAttribute("data-angle") || 0),
        renderHTML: (attributes) => {
          const angle = Math.max(-180, Math.min(180, Number(attributes.angle ?? 0)));
          return {
            "data-angle": angle ? angle : undefined,
            ...(Math.abs(angle) > 0.01 ? { style: `transform:rotate(${angle}deg)` } : {}),
          };
        },
      },
      flipH: {
        default: false,
        parseHTML: (element) => element.getAttribute("data-flip-h") === "1",
        renderHTML: (attributes) => ({ "data-flip-h": attributes.flipH ? "1" : "0" }),
      },
      flipV: {
        default: false,
        parseHTML: (element) => element.getAttribute("data-flip-v") === "1",
        renderHTML: (attributes) => ({ "data-flip-v": attributes.flipV ? "1" : "0" }),
      },
      originalSrc: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-original-src"),
        renderHTML: (attributes) =>
          attributes.originalSrc ? { "data-original-src": attributes.originalSrc } : {},
      },
    };
  },
});
