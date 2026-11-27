import { Mark } from "@tiptap/core";

export const DocComment = Mark.create({
  name: "comment",
  inclusive: false,
  addAttributes() {
    return {
      commentId: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-comment-id"),
        renderHTML: (attributes) => ({ "data-comment-id": attributes.commentId }),
      },
      resolved: {
        default: false,
        parseHTML: (element) => element.classList.contains("is-resolved"),
        renderHTML: (attributes) => (attributes.resolved ? { class: "is-resolved" } : {}),
      },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-comment-id]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", { ...HTMLAttributes, class: `doc-comment${HTMLAttributes.resolved ? " is-resolved" : ""}` }, 0];
  },
});
