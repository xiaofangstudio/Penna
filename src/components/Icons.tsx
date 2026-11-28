import type { ReactNode } from "react";

type IconName =
  | "plus"
  | "folder"
  | "arrow-left"
  | "arrow-right"
  | "save"
  | "undo"
  | "redo"
  | "chevron"
  | "page"
  | "pen"
  | "check"
  | "x"
  | "clock"
  | "more"
  | "file"
  | "align-left"
  | "align-center"
  | "align-right"
  | "align-justify"
  | "list"
  | "ordered"
  | "quote"
  | "code"
  | "table"
  | "image"
  | "palette"
  | "highlight"
  | "link"
  | "eraser"
  | "toc"
  | "comment"
  | "printer"
  | "search"
  | "sun"
  | "moon"
  | "footnote"
  | "caption";

const paths: Record<IconName, ReactNode> = {
  plus: (
    <>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </>
  ),
  folder: (
    <>
      <path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />
      <path d="M3.5 10h17" />
    </>
  ),
  "arrow-left": (
    <>
      <path d="M19 12H5" />
      <path d="M11 6l-6 6 6 6" />
    </>
  ),
  "arrow-right": (
    <>
      <path d="M5 12h14" />
      <path d="M13 6l6 6-6 6" />
    </>
  ),
  save: (
    <>
      <path d="M5 3.5h11l3 3v13a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z" />
      <path d="M8 3.5v6h7v-6" />
      <path d="M7 17.5h10" />
    </>
  ),
  undo: (
    <>
      <path d="M9 7H5v-4" />
      <path d="M5.2 7.2A7 7 0 1 1 5 15" />
    </>
  ),
  redo: (
    <>
      <path d="M15 7h4v-4" />
      <path d="M18.8 7.2A7 7 0 1 0 19 15" />
    </>
  ),
  chevron: <path d="M7 9.5l5 5 5-5" />,
  page: (
    <>
      <path d="M6.5 3.5h7l4 4v13a1 1 0 0 1-1 1h-10a1 1 0 0 1-1-1v-16a1 1 0 0 1 1-1z" />
      <path d="M13.5 3.5v4h4" />
      <path d="M9 12h6M9 15.5h6" />
    </>
  ),
  pen: (
    <>
      <path d="M4 20l1.2-4.6L16.4 4.2a1.6 1.6 0 0 1 2.3 0l1.1 1.1a1.6 1.6 0 0 1 0 2.3L8.6 18.8z" />
      <path d="M14.8 5.8l3.4 3.4" />
    </>
  ),
  check: <path d="M5 12.5l4.2 4.2L19 7.3" />,
  x: (
    <>
      <path d="M6 6l12 12" />
      <path d="M18 6l-12 12" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5v5l3 2" />
    </>
  ),
  more: (
    <>
      <circle cx="6.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="17.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  file: (
    <>
      <path d="M6.5 3.5h7l4 4v13a1 1 0 0 1-1 1h-10a1 1 0 0 1-1-1v-16a1 1 0 0 1 1-1z" />
      <path d="M13.5 3.5v4h4" />
    </>
  ),
  "align-left": (
    <>
      <path d="M5 6.5h14M5 11h9M5 15.5h14M5 20h7" />
    </>
  ),
  "align-center": (
    <>
      <path d="M5 6.5h14M7.5 11h9M5 15.5h14M8.5 20h7" />
    </>
  ),
  "align-right": (
    <>
      <path d="M5 6.5h14M10 11h9M5 15.5h14M12 20h7" />
    </>
  ),
  "align-justify": (
    <>
      <path d="M5 6.5h14M5 11h14M5 15.5h14M5 20h14" />
    </>
  ),
  list: (
    <>
      <circle cx="6" cy="7" r="1" fill="currentColor" stroke="none" />
      <circle cx="6" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="6" cy="17" r="1" fill="currentColor" stroke="none" />
      <path d="M9.5 7h9M9.5 12h9M9.5 17h9" />
    </>
  ),
  ordered: (
    <>
      <path d="M4.5 6.5h1.5v3M4.5 9.5h2M4.5 13.5c1.5-.9 2 .2 2 1 0 .8-1 1.4-2 1.5M4.5 18.5h2M4.5 20.2h2" />
      <path d="M9.5 7h9M9.5 12h9M9.5 17h9" />
    </>
  ),
  quote: (
    <>
      <path d="M6.5 7.5h4v4h-2c0 2-1 3.2-2.5 4M14.5 7.5h4v4h-2c0 2-1 3.2-2.5 4" />
    </>
  ),
  code: (
    <>
      <path d="M9 7l-4.5 5L9 17M15 7l4.5 5L15 17" />
    </>
  ),
  table: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="1.6" />
      <path d="M4 9.5h16M4 14.5h16M9.5 5v14M14.5 5v14" />
    </>
  ),
  image: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="2" />
      <circle cx="8.5" cy="9.5" r="1.4" />
      <path d="M5.5 16.5l4.2-4 3.2 3 2.4-2.2 3.2 3.2" />
    </>
  ),
  palette: (
    <>
      <path d="M12 4a8 8 0 1 0 0 16c1.4 0 1.7-1 1.2-2-.6-1.2.2-2 1.4-2H16a4 4 0 0 0 0-8h-4z" />
      <circle cx="8.5" cy="9.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="12" cy="8" r="1" fill="currentColor" stroke="none" />
      <circle cx="15.5" cy="10" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  highlight: (
    <>
      <path d="M4.5 16.5l6.2-6.2 4.5 4.5-6.2 6.2z" />
      <path d="M11.6 9.5l3-3a1.5 1.5 0 0 1 2.1 0l2.9 2.9a1.5 1.5 0 0 1 0 2.1l-3 3M4 20.5h9" />
    </>
  ),
  link: (
    <>
      <path d="M10 14a3.6 3.6 0 0 0 5 0l2.8-2.8a3.6 3.6 0 0 0-5-5L11 8" />
      <path d="M14 10a3.6 3.6 0 0 0-5 0l-2.8 2.8a3.6 3.6 0 0 0 5 5L13 16" />
    </>
  ),
  eraser: (
    <>
      <path d="M8 17.5l-3-3a2 2 0 0 1 0-2.8l6.2-6.2a2 2 0 0 1 2.8 0l3 3a2 2 0 0 1 0 2.8l-6.2 6.2H8z" />
      <path d="M9 9l6 6M5 20.5h14" />
    </>
  ),
  toc: (
    <>
      <path d="M5 6.5h6M5 12h9M5 17.5h6" />
      <path d="M15.5 5.5h2v13" />
      <path d="M14 18.5h5" />
    </>
  ),
  comment: (
    <>
      <path d="M4.5 6.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-6l-4.5 3.5v-3.5h-.5a2 2 0 0 1-2-2z" />
      <path d="M8 9.5h8M8 12.5h5" />
    </>
  ),
  printer: (
    <>
      <path d="M7 9V4.5h10V9" />
      <path d="M5.5 9h13a2 2 0 0 1 2 2v5h-3v3h-11v-3h-3v-5a2 2 0 0 1 2-2z" />
      <path d="M7 16.5h10v3.5H7z" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="5.5" />
      <path d="M15 15l5 5" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 3v2.2M12 18.8v2.2M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6" />
    </>
  ),
  moon: (
    <>
      <path d="M19.5 15.3a7.8 7.8 0 0 1-10.8-10 8.2 8.2 0 1 0 10.8 10z" />
    </>
  ),
  footnote: (
    <>
      <path d="M7 5.5h10M8.5 10h7M10 14.5h4" />
      <path d="M5 19.5h14" />
      <path d="M16.5 4.5l2 2" />
    </>
  ),
  caption: (
    <>
      <rect x="4" y="5" width="16" height="11" rx="1.5" />
      <path d="M4 20h16" />
      <path d="M7.5 8l2.5 3 2.2-2.4 3.8 4.4" />
    </>
  ),
};

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}
