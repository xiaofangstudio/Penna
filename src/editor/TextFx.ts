import { Mark, mergeAttributes } from "@tiptap/core";

export type TextFxAttrs = {
  shadow: boolean;
  outline: boolean;
  glow: boolean;
  fxColor: string;
};

const FX_CSS = (attrs: TextFxAttrs) => {
  const css: string[] = [];
  if (attrs.outline) css.push(`-webkit-text-stroke:1px ${attrs.fxColor}`, "color:transparent");
  if (attrs.shadow) css.push("text-shadow:2px 2px 2px rgba(0,0,0,0.35)");
  if (attrs.glow) css.push(`text-shadow:0 0 6px ${attrs.fxColor}`);
  return css.join(";");
};

export const TextFx = Mark.create({
  name: "textFx",
  inclusive: false,
  addAttributes() {
    return {
      shadow: {
        default: false,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-fx-shadow") === "1",
        renderHTML: (attributes: Record<string, unknown>) => (attributes.shadow ? { "data-fx-shadow": "1" } : {}),
      },
      outline: {
        default: false,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-fx-outline") === "1",
        renderHTML: (attributes: Record<string, unknown>) => (attributes.outline ? { "data-fx-outline": "1" } : {}),
      },
      glow: {
        default: false,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-fx-glow") === "1",
        renderHTML: (attributes: Record<string, unknown>) => (attributes.glow ? { "data-fx-glow": "1" } : {}),
      },
      fxColor: {
        default: "#b42318",
        parseHTML: (element: HTMLElement) => element.getAttribute("data-fx-color") ?? "#b42318",
        renderHTML: (attributes: Record<string, unknown>) => ({ "data-fx-color": String(attributes.fxColor ?? "#b42318") }),
      },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-text-fx]" }];
  },
  renderHTML({ HTMLAttributes }) {
    const attrs = HTMLAttributes as Record<string, unknown>;
    const css = FX_CSS({
      shadow: Boolean(attrs["data-fx-shadow"]),
      outline: Boolean(attrs["data-fx-outline"]),
      glow: Boolean(attrs["data-fx-glow"]),
      fxColor: String(attrs["data-fx-color"] ?? "#b42318"),
    });
    const merged = mergeAttributes(HTMLAttributes, { "data-text-fx": "1" }, css ? { style: css } : {});
    return ["span", merged, 0];
  },
});

export function currentTextFx(editor: { isActive: (name: string, attrs?: Record<string, unknown>) => boolean } | null) {
  return {
    shadow: Boolean(editor?.isActive("textFx", { shadow: true })),
    outline: Boolean(editor?.isActive("textFx", { outline: true })),
    glow: Boolean(editor?.isActive("textFx", { glow: true })),
  };
}
