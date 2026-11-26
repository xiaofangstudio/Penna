import { Extension } from "@tiptap/core";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    typography: {
      setFontSize: (size: string | null) => ReturnType;
      setFontFamily: (family: string | null) => ReturnType;
    };
  }
}

export const Typography = Extension.create({
  name: "typography",

  addGlobalAttributes() {
    return [
      {
        types: ["textStyle"],
        attributes: {
          fontSize: {
            default: null,
            parseHTML: (element) => element.style.fontSize || null,
            renderHTML: (attributes) =>
              attributes.fontSize ? { style: `font-size:${String(attributes.fontSize)}` } : {},
          },
          fontFamily: {
            default: null,
            parseHTML: (element) => element.style.fontFamily || null,
            renderHTML: (attributes) =>
              attributes.fontFamily ? { style: `font-family:${String(attributes.fontFamily)}` } : {},
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      setFontSize:
        (size) =>
        ({ chain }) =>
          size ? chain().setMark("textStyle", { fontSize: size }).run() : chain().setMark("textStyle", { fontSize: null }).run(),
      setFontFamily:
        (family) =>
        ({ chain }) =>
          family
            ? chain().setMark("textStyle", { fontFamily: family }).run()
            : chain().setMark("textStyle", { fontFamily: null }).run(),
    };
  },
});
