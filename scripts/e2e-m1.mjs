import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = process.env.PENNA_REVIEW_DIR || path.join(root, "review-0.2.0");
const cdp = process.env.PENNA_CDP || "9446";
const savePath = path.join(out, "M1-E2E.penna").replaceAll("\\", "/");
const sampleImage = path.join(out, "sample-image.png");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

fs.mkdirSync(out, { recursive: true });
fs.rmSync(savePath, { recursive: true, force: true });
const svg = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="520" height="300"><rect width="520" height="300" fill="#3b5bdb"/><rect x="26" y="26" width="468" height="248" fill="none" stroke="#ffffff" stroke-width="2"/><text x="260" y="146" font-family="Georgia,serif" font-size="52" fill="#ffffff" text-anchor="middle">PENNA</text><text x="260" y="190" font-family="sans-serif" font-size="16" fill="#dbe3ff" text-anchor="middle">A4 · 纸面排版样张</text></svg>',
);
await sharp(svg).png().toFile(sampleImage);

const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${cdp}`, defaultViewport: null });
const pages = await browser.pages();
const page = pages.find((item) => item.url().includes("1422") || item.url().includes("tauri")) || pages[0];
if (!page) throw new Error("找不到 Penna 窗口页面");

const errors = [];
page.on("console", (message) => {
  if (message.type() === "error") errors.push(message.text());
});
page.on("pageerror", (error) => errors.push(error.stack || String(error)));
const lines = [];
const log = (line) => {
  lines.push(line);
  console.log(line);
};

await page.setViewport({ width: 1280, height: 820, deviceScaleFactor: 1.5 });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForSelector('[data-phase="welcome"]', { timeout: 10000 });
await page.click(".welcome-hero .btn-primary");
await page.waitForSelector('[data-phase="editor"]', { timeout: 10000 });
await sleep(400);

const base = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "M1 能写：富文本、表格与图片" }] },
    { type: "paragraph", content: [{ type: "text", text: "第一段：正文样式与颜色测试。选中这一段，换成标题或换一种颜色。" }] },
    { type: "heading", attrs: { level: 4 }, content: [{ type: "text", text: "四、块级样式" }] },
    { type: "blockquote", content: [{ type: "paragraph", content: [{ type: "text", text: "引用不是装饰，是把别人的话放在自己的纸面上。" }] }] },
    { type: "codeBlock", content: [{ type: "text", text: "const page = { size: 'A4', flow: 'top-to-bottom' };" }] },
    {
      type: "bulletList",
      content: [
        { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "无序：纸、字、页" }] }] },
        { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "有序：写、排、存" }] }] },
      ],
    },
    { type: "heading", attrs: { level: 5 }, content: [{ type: "text", text: "五、字符样式" }] },
    {
      type: "paragraph",
      content: [
        { type: "text", marks: [{ type: "bold" }], text: "加粗" },
        { type: "text", text: "、" },
        { type: "text", marks: [{ type: "italic" }], text: "斜体" },
        { type: "text", text: "、" },
        { type: "text", marks: [{ type: "underline" }], text: "下划线" },
        { type: "text", text: "、" },
        { type: "text", marks: [{ type: "strike" }], text: "删除线" },
        { type: "text", text: "、" },
        { type: "text", marks: [{ type: "textStyle", attrs: { color: "#3b5bdb" } }], text: "靛蓝字" },
        { type: "text", text: "、" },
        { type: "text", marks: [{ type: "highlight", attrs: { color: "#ffe066" } }], text: "高亮" },
        { type: "text", text: "、上标 " },
        { type: "text", marks: [{ type: "superscript" }], text: "2" },
        { type: "text", text: "、下标 " },
        { type: "text", marks: [{ type: "subscript" }], text: "2" },
        { type: "text", text: "、" },
        { type: "text", marks: [{ type: "link", attrs: { href: "https://example.com" } }], text: "一个链接" },
        { type: "text", text: "。" },
      ],
    },
    {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "项目" }] }] },
            { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "状态" }] }] },
            { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "备注" }] }] },
          ],
        },
        {
          type: "tableRow",
          content: [
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "富文本" }] }] },
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "完成" }] }] },
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "H1–H6 / 引用 / 代码" }] }] },
          ],
        },
        {
          type: "tableRow",
          content: [
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "表格" }] }] },
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "完成" }] }] },
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "增删行列" }] }] },
          ],
        },
      ],
    },
  ],
};
for (let index = 0; index < 26; index += 1) {
  base.content.push({
    type: "paragraph",
    content: [{ type: "text", text: `第 ${index + 1} 段。纸张的版心固定，段落自然向下流；分页只发生在块与块之间，表格和图片会整体留在同一页。` }],
  });
}

await page.evaluate((json) => window.__penna.editor.setDocument(json), base);
await sleep(900);
await page.screenshot({ path: path.join(out, "100-editor-m1.png") });
const initial = await page.evaluate(() => ({
  pages: document.querySelectorAll(".page-card").length,
  h4: document.querySelectorAll(".penna-prose h4").length,
  h5: document.querySelectorAll(".penna-prose h5").length,
  quote: document.querySelectorAll(".penna-prose blockquote").length,
  code: document.querySelectorAll(".penna-prose pre").length,
  list: document.querySelectorAll(".penna-prose ul").length,
  table: document.querySelectorAll(".penna-prose table").length,
  link: document.querySelectorAll(".penna-prose a").length,
  highlight: document.querySelectorAll(".penna-prose mark").length,
}));
assert.ok(initial.pages >= 3, `长文分页异常 ${initial.pages}`);
assert.equal(initial.h4, 1);
assert.equal(initial.h5, 1);
assert.equal(initial.quote, 1);
assert.equal(initial.code, 1);
assert.equal(initial.list, 1);
assert.equal(initial.table, 1);
assert.equal(initial.link, 1);
assert.ok(initial.highlight >= 1);
log(`RICH BASE OK · ${initial.pages} 页 · H4/H5 / 引用 / 代码块 / 列表 / 表格 / 链接 / 高亮`);

// 选区改字色
assert.equal(await page.evaluate(() => window.__penna.editor.selectParagraph(1)), true);
await page.click('.format-bar .tool-btn[title="文字颜色"]');
await sleep(200);
const palette = await page.evaluate(() => ({
  open: Boolean(document.querySelector(".palette-pop")),
  swatches: document.querySelectorAll(".palette-pop .swatch").length,
}));
assert.equal(palette.open, true);
assert.equal(palette.swatches, 8);
await page.screenshot({ path: path.join(out, "101-color-palette.png") });
await page.click('.palette-pop .swatch[title="朱红"]');
await sleep(300);
const colorMark = await page.evaluate(() => {
  const json = window.__penna.editor.getJSON();
  let color = null;
  const walk = (node) => {
    if (node.marks) {
      for (const mark of node.marks) {
        if (mark.type === "textStyle" && mark.attrs?.color === "#c92a2a") color = mark.attrs.color;
      }
    }
    (node.content || []).forEach(walk);
  };
  walk(json);
  return color;
});
assert.equal(colorMark, "#c92a2a");
log("TEXT COLOR OK · 朱红 #c92a2a 写入选区");

// 段落样式改标题 4
await page.click(".style-trigger");
await sleep(200);
await page.screenshot({ path: path.join(out, "102-style-menu-h4.png") });
const styleMenu = await page.evaluate(() => ({
  items: document.querySelectorAll(".style-item").length,
  labels: [...document.querySelectorAll(".style-item .style-preview")].map((node) => node.textContent),
}));
assert.equal(styleMenu.items, 12);
assert.ok(styleMenu.labels.includes("标题 4"));
await page.click(".style-item.level-4");
await sleep(300);
const styled = await page.evaluate(() => ({
  h4: document.querySelectorAll(".penna-prose h4").length,
  label: document.querySelector(".style-trigger span")?.textContent,
}));
assert.equal(styled.h4, 2);
assert.equal(styled.label, "标题 4");
log("STYLE OK · 正文 / H1–H6 / 引用 / 代码块，段落改为标题 4");

// 插入图片
await page.evaluate(() => window.__penna.editor.focus("end"));
await sleep(120);
const input = await page.$(".hidden-file");
assert.ok(input, "缺少图片文件输入");
await input.uploadFile(sampleImage);
await page.waitForFunction(() => document.querySelectorAll(".penna-prose img.doc-image").length === 1, { timeout: 10000 });
await sleep(600);
const imageInfo = await page.evaluate(() => {
  const image = document.querySelector(".penna-prose img.doc-image");
  return image
    ? {
        src: image.getAttribute("src")?.slice(0, 30),
        width: image.getAttribute("width"),
        height: image.getAttribute("height"),
        rendered: Math.round(image.getBoundingClientRect().width),
      }
    : null;
});
assert.ok(imageInfo?.src?.startsWith("data:image/png"));
assert.equal(imageInfo?.width, "520");
assert.equal(imageInfo?.height, "300");
assert.ok((imageInfo?.rendered ?? 0) <= 606);
log(`IMAGE OK · ${imageInfo?.width}×${imageInfo?.height} · 渲染宽 ${imageInfo?.rendered}px`);

// 图片插入后处于选中态，先落一个新段落，避免下一步插入表格时替换图片
await page.keyboard.press("ArrowRight");
await page.keyboard.press("Enter");
await sleep(150);

// 插入 2×2 表格，再加一行
await page.evaluate(() => window.__penna.editor.focus("end"));
await page.click('.format-bar .tool-btn[title="表格"]');
await sleep(200);
await page.click('.insert-cell[title="2 行 × 2 列"]');
await sleep(400);
let tableInfo = await page.evaluate(() => {
  const tables = [...document.querySelectorAll(".penna-prose table")];
  const last = tables[tables.length - 1];
  return {
    tables: tables.length,
    rows: last?.querySelectorAll("tr").length,
    cells: last?.querySelectorAll("td, th").length,
    header: last?.querySelectorAll("th").length,
  };
});
assert.equal(tableInfo.tables, 2);
assert.equal(tableInfo.rows, 2);
assert.equal(tableInfo.cells, 4);
assert.equal(tableInfo.header, 2);
await page.evaluate(() => document.querySelector(".penna-prose table:last-of-type td")?.click());
await page.click('.format-bar .tool-btn[title="表格"]');
await sleep(200);
const tableMenu = await page.evaluate(() => ({
  actions: document.querySelectorAll(".table-action").length,
  labels: [...document.querySelectorAll(".table-action")].map((node) => node.textContent?.trim()),
}));
assert.equal(tableMenu.actions, 10);
assert.ok(tableMenu.labels.includes("下方插行"));
assert.ok(tableMenu.labels.includes("合并单元格"));
assert.ok(tableMenu.labels.includes("拆分单元格"));
await page.screenshot({ path: path.join(out, "103-table-menu.png") });
await page.click('.table-action:nth-child(2)');
await sleep(300);
await page.keyboard.type("M1 新增行", { delay: 20 });
tableInfo = await page.evaluate(() => {
  const tables = [...document.querySelectorAll(".penna-prose table")];
  const last = tables[tables.length - 1];
  return { rows: last?.querySelectorAll("tr").length, text: last?.innerText };
});
assert.equal(tableInfo.rows, 3);
assert.ok(tableInfo.text?.includes("M1 新增行"));
log("TABLE OK · 2×2 插入 · 标题行 · 下方插行后 3 行");

await page.evaluate(() => {
  const tables = [...document.querySelectorAll(".penna-prose table")];
  tables[tables.length - 1]?.scrollIntoView({ block: "center" });
});
await sleep(300);
await page.screenshot({ path: path.join(out, "104-image-table.png") });

const countsAfterEdit = await page.evaluate(() => {
  const json = window.__penna.editor.getJSON();
  const counts = { tables: 0, images: 0, color: 0, highlight: 0, link: 0, superscript: 0, subscript: 0, strike: 0 };
  const walk = (node) => {
    if (node.type === "table") counts.tables += 1;
    if (node.type === "image") counts.images += 1;
    for (const mark of node.marks || []) {
      if (mark.type === "textStyle" && mark.attrs?.color) counts.color += 1;
      if (mark.type === "highlight") counts.highlight += 1;
      if (mark.type === "link") counts.link += 1;
      if (mark.type === "superscript") counts.superscript += 1;
      if (mark.type === "subscript") counts.subscript += 1;
      if (mark.type === "strike") counts.strike += 1;
    }
    (node.content || []).forEach(walk);
  };
  walk(json);
  return counts;
});
assert.equal(countsAfterEdit.tables, 2);
assert.equal(countsAfterEdit.images, 1);
assert.ok(countsAfterEdit.color >= 2);
assert.ok(countsAfterEdit.highlight >= 1);
assert.ok(countsAfterEdit.link >= 1);
assert.ok(countsAfterEdit.superscript >= 1);
assert.ok(countsAfterEdit.subscript >= 1);
assert.ok(countsAfterEdit.strike >= 1);
log(`NODE COUNT OK · 表 ${countsAfterEdit.tables} · 图 ${countsAfterEdit.images} · 字色 ${countsAfterEdit.color} · 高亮 / 链接 / 上下标 / 删除线`);

const saved = await page.evaluate((target) => window.__penna.saveTo(target), savePath);
assert.equal(saved, true);
await sleep(400);
assert.ok(fs.existsSync(path.join(savePath, "document.json")));
const savedJson = JSON.parse(fs.readFileSync(path.join(savePath, "document.json"), "utf8"));
let savedCounts = { tables: 0, images: 0 };
const walkSaved = (node) => {
  if (node.type === "table") savedCounts.tables += 1;
  if (node.type === "image") savedCounts.images += 1;
  (node.content || []).forEach(walkSaved);
};
walkSaved(savedJson);
assert.equal(savedCounts.tables, 2);
assert.equal(savedCounts.images, 1);
const docBytes = fs.statSync(path.join(savePath, "document.json")).size;
assert.ok(docBytes > 8000, `document.json 过小 ${docBytes}`);
log(`SAVE OK · document.json ${docBytes} B · 表 ${savedCounts.tables} · 图 ${savedCounts.images}`);

await page.evaluate(() => window.__penna.back());
await page.waitForSelector('[data-phase="welcome"]', { timeout: 8000 });
await page.evaluate((target) => window.__penna.openPath(target), savePath);
await page.waitForSelector('[data-phase="editor"]', { timeout: 8000 });
await page.waitForFunction(() => document.querySelectorAll(".page-card").length >= 3, { timeout: 10000 });
await sleep(1000);
await page.screenshot({ path: path.join(out, "105-reopen.png") });
const reopened = await page.evaluate(() => ({
  pages: document.querySelectorAll(".page-card").length,
  tables: document.querySelectorAll(".penna-prose table").length,
  images: document.querySelectorAll(".penna-prose img.doc-image").length,
  h4: document.querySelectorAll(".penna-prose h4").length,
  quote: document.querySelectorAll(".penna-prose blockquote").length,
  state: document.querySelector(".doc-state")?.textContent,
  status: document.querySelector(".status-center")?.textContent,
}));
assert.ok(reopened.pages >= 3);
assert.equal(reopened.tables, 2);
assert.equal(reopened.images, 1);
assert.equal(reopened.h4, 2);
assert.equal(reopened.quote, 1);
assert.equal(reopened.state, "已保存");
assert.ok(reopened.status?.includes(`/ 共 ${reopened.pages} 页`));
log(`REOPEN OK · ${reopened.pages} 页 · 表 ${reopened.tables} · 图 ${reopened.images} · H4 ${reopened.h4} · ${reopened.status}`);

await page.setViewport({ width: 900, height: 620, deviceScaleFactor: 1.5 });
await sleep(800);
await page.evaluate(() => {
  const scroll = document.querySelector(".paper-scroll");
  if (scroll) scroll.scrollTop = 0;
});
await sleep(200);
await page.screenshot({ path: path.join(out, "106-editor-900.png") });
const narrow = await page.evaluate(() => {
  const bar = document.querySelector(".format-bar")?.getBoundingClientRect();
  const track = document.querySelector(".format-track");
  const lastButton = [...document.querySelectorAll(".format-bar .tool-btn")].pop()?.getBoundingClientRect();
  return {
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    bar: bar ? { left: Math.round(bar.left), right: Math.round(bar.right) } : null,
    track: track ? { client: track.clientWidth, scroll: track.scrollWidth } : null,
    last: lastButton ? { left: Math.round(lastButton.left), right: Math.round(lastButton.right) } : null,
    pageWidth: Math.round(document.querySelector(".page-card")?.getBoundingClientRect().width ?? 0),
  };
});
assert.equal(narrow.overflow, false, "900 窗口横向溢出");
assert.ok(narrow.bar && narrow.bar.left >= 0 && narrow.bar.right <= 900, `工具栏越界 ${JSON.stringify(narrow.bar)}`);
assert.ok((narrow.track?.scroll ?? 0) <= (narrow.track?.client ?? 0) + 1, `格式条横向溢出 ${JSON.stringify(narrow.track)}`);
assert.ok(narrow.last && narrow.last.right <= 900, `最右工具越界 ${JSON.stringify(narrow.last)}`);
assert.equal(narrow.pageWidth, 794);
log(`LAYOUT 900 OK · 格式条 ${JSON.stringify(narrow.track)} · 最右工具 ${narrow.last?.right} · 纸张 794`);

// 900 高度下弹层不越界
await page.click('.format-bar .tool-btn[title="表格"]');
await sleep(200);
const tablePop = await page.evaluate(() => {
  const node = document.querySelector(".table-pop")?.getBoundingClientRect();
  return node ? { top: Math.round(node.top), bottom: Math.round(node.bottom), left: Math.round(node.left), right: Math.round(node.right) } : null;
});
assert.ok(tablePop && tablePop.right <= 900 && tablePop.bottom <= 620, `900 表格弹层越界 ${JSON.stringify(tablePop)}`);
await page.screenshot({ path: path.join(out, "107-table-900.png") });
await page.keyboard.press("Escape");
await page.click(".style-trigger");
await sleep(200);
const stylePop = await page.evaluate(() => {
  const node = document.querySelector(".style-menu")?.getBoundingClientRect();
  return node ? { top: Math.round(node.top), bottom: Math.round(node.bottom), left: Math.round(node.left), right: Math.round(node.right) } : null;
});
assert.ok(stylePop && stylePop.right <= 900 && stylePop.bottom <= 620, `900 样式菜单越界 ${JSON.stringify(stylePop)}`);
await page.screenshot({ path: path.join(out, "108-style-900.png") });
await page.keyboard.press("Escape");
log(`POPOVER 900 OK · 表格 ${JSON.stringify(tablePop)} · 样式菜单 ${JSON.stringify(stylePop)}`);

assert.deepEqual(errors, [], `控制台错误：${errors.join(" | ")}`);
fs.writeFileSync(path.join(out, process.env.PENNA_E2E_LOG || "m1-e2e.txt"), `${lines.join("\n")}\n`, "utf8");
await browser.disconnect();
console.log("\nALL PENNA M1 CHECKS PASSED");
