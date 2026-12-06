import Image from "@tiptap/extension-image";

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
      borderWidth: {
        default: 0,
        parseHTML: (element) => Number(element.getAttribute("data-border-width") || 0),
        renderHTML: (attributes) => (attributes.borderWidth ? { "data-border-width": attributes.borderWidth } : {}),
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
