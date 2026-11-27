import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const root = process.cwd();
const out = process.env.PENNA_REVIEW_DIR || path.join(root, "review-0.7.0");
fs.mkdirSync(out, { recursive: true });
const cdp = process.env.PENNA_CDP || "http://127.0.0.1:9465";
const sample = path.join(root, "review-0.6.0", "regression", "sample-image.png");
const htmlPath = path.join(out, "M6-导出.html");
const docxPath = path.join(out, "M6-导出.docx");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const browser = await puppeteer.connect({ browserURL: cdp, defaultViewport: null });
const page = (await browser.pages()).find((item) => item.url().includes("1422") || item.url().includes("tauri")) || (await browser.pages())[0];
const errors = [];
page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
page.on("pageerror", (error) => errors.push(String(error)));
await page.waitForFunction(() => Boolean(window.__penna), { timeout: 30000 });
await page.setViewport({ width: 1280, height: 820, deviceScaleFactor: 1 });
await page.evaluate(() => window.__penna.newDocument());
await sleep(500);

const png = fs.readFileSync(sample).toString("base64");
const cell = (text, type = "tableCell") => ({
  type,
  attrs: { colspan: 1, rowspan: 1, colwidth: null },
  content: [{ type: "paragraph", content: text ? [{ type: "text", text }] : [] }],
});
const document = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "0.7.0 表格与图片" }] },
    { type: "paragraph", content: [{ type: "text", text: "拖动单元格可合并，拖列线可改列宽。" }] },
    {
      type: "table",
      content: [
        { type: "tableRow", content: [cell("A", "tableHeader"), cell("B", "tableHeader"), cell("C", "tableHeader")] },
        { type: "tableRow", content: [cell("甲"), cell("乙"), cell("丙")] },
      ],
    },
    { type: "paragraph", content: [{ type: "text", text: "图片设置：" }] },
    {
      type: "paragraph",
      attrs: { textAlign: "center" },
      content: [{ type: "image", attrs: { src: `data:image/png;base64,${png}`, alt: "PENNA", width: 520, height: 300 } }],
    },
    { type: "paragraph", content: [{ type: "text", text: "结束。" }] },
  ],
};
await page.evaluate((doc) => window.__penna.editor.setDocument(doc), document);
await sleep(700);

const json = () => page.evaluate(() => window.__penna.editor.getJSON());
const tableRow = (doc, row = 0) => doc.content[2]?.content?.[row]?.content ?? [];
const imageNode = (doc) => doc.content.find((node) => node.type === "image");
const openTable = async () => {
  await page.evaluate(() => {
    const button = [...document.querySelectorAll(".tool-btn")].find((item) => item.title === "表格");
    if (button instanceof HTMLElement) button.click();
  });
  await sleep(220);
};
const actions = () => page.evaluate(() => [...document.querySelectorAll(".table-action")].map((item) => ({ label: item.textContent, disabled: item.disabled })));
const clickAction = (label) => page.evaluate((name) => {
  const button = [...document.querySelectorAll(".table-action")].find((item) => item.textContent === name);
  if (button instanceof HTMLElement && !button.disabled) { button.click(); return true; }
  return false;
}, label);
const cellPoints = () => page.evaluate(() => [...document.querySelectorAll(".penna-prose table th, .penna-prose table td")].slice(0, 6).map((node) => {
  const rect = node.getBoundingClientRect();
  return { text: node.textContent, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, right: rect.right };
}));
const dragCells = async (from, to) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
  await sleep(350);
};

let points = await cellPoints();
if (points.length < 2) throw new Error("表格单元格没有渲染");
await dragCells(points[0], points[1]);
await openTable();
let list = await actions();
if (list.find((item) => item.label === "合并单元格")?.disabled) throw new Error("跨单元格拖动后合并按钮仍禁用");
if (!list.find((item) => item.label === "拆分单元格")?.disabled) throw new Error("未合并时拆分按钮不应可用");
await page.screenshot({ path: path.join(out, "960-table-selection.png") });
console.log("TABLE SELECT", JSON.stringify(points.map((item) => item.text)));

if (!(await clickAction("合并单元格"))) throw new Error("合并单元格没有执行");
await sleep(350);
let doc = await json();
let row = tableRow(doc);
if (row.length !== 2 || row[0]?.attrs?.colspan !== 2) throw new Error(`合并结果不正确：${JSON.stringify(row.map((item) => item.attrs))}`);
const mergedText = JSON.stringify(row[0]);
if (!mergedText.includes('"A"') || !mergedText.includes('"B"')) throw new Error("合并后 A/B 内容未保留");
await openTable();
list = await actions();
if (list.find((item) => item.label === "拆分单元格")?.disabled) throw new Error("合并后拆分按钮仍禁用");
await page.screenshot({ path: path.join(out, "961-table-merged.png") });
console.log("TABLE MERGED", JSON.stringify(row.map((item) => item.attrs)));

if (!(await clickAction("拆分单元格"))) throw new Error("拆分单元格没有执行");
await sleep(350);
doc = await json();
row = tableRow(doc);
if (row.length !== 3 || row.some((item) => item.attrs?.colspan !== 1)) throw new Error(`拆分结果不正确：${JSON.stringify(row.map((item) => item.attrs))}`);
if (!JSON.stringify(row[0]).includes('"A"') || !JSON.stringify(row[0]).includes('"B"')) throw new Error("拆分后 A/B 内容丢失");
console.log("TABLE SPLIT", JSON.stringify(row.map((item) => item.attrs)));

points = await cellPoints();
const border = { x: points[0].right - 2, y: points[0].y };
await page.mouse.move(border.x, border.y);
await sleep(300);
if (!(await page.evaluate(() => Boolean(document.querySelector(".column-resize-handle"))))) throw new Error("列宽拖拽手柄没有出现");
await page.mouse.down();
await page.mouse.move(border.x + 50, border.y, { steps: 10 });
await page.mouse.up();
await sleep(350);
doc = await json();
const widths = tableRow(doc).map((item) => item.attrs?.colwidth);
if (!widths[0]?.[0] || widths[0][0] < 200) throw new Error(`列宽没有写入：${JSON.stringify(widths)}`);
await page.screenshot({ path: path.join(out, "962-column-resize.png") });
console.log("COLUMN RESIZE", JSON.stringify(widths));

points = await cellPoints();
await dragCells(points[0], points[1]);
await openTable();
if (!(await clickAction("合并单元格"))) throw new Error("导出前重新合并失败");
await sleep(300);

const imagePoint = await page.evaluate(() => {
  const node = document.querySelector(".penna-prose img.doc-image");
  const rect = node?.getBoundingClientRect();
  return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null;
});
if (!imagePoint) throw new Error("图片没有渲染");
await page.mouse.click(imagePoint.x, imagePoint.y);
await sleep(250);
const imageButton = await page.evaluate(() => {
  const button = [...document.querySelectorAll(".tool-btn")].find((item) => item.title === "图片设置");
  if (button instanceof HTMLElement) button.click();
  return Boolean(button);
});
if (!imageButton) throw new Error("选中图片后没有出现图片设置入口");
await sleep(250);
if (!(await page.$(".image-pop"))) throw new Error("图片设置面板没有打开");
await page.evaluate(() => {
  const button = [...document.querySelectorAll(".image-size")].find((item) => item.textContent === "50%");
  if (button instanceof HTMLElement) button.click();
});
await sleep(350);
doc = await json();
let image = imageNode(doc)?.attrs;
const textWidth = await page.evaluate(() => document.querySelector(".ProseMirror")?.clientWidth ?? 0);
if (!image?.width || Math.abs(image.width - Math.round(textWidth * 0.5)) > 3) throw new Error(`50% 宽度不正确：${JSON.stringify(image)} / 版心 ${textWidth}`);
if (!image.height || Math.abs(image.width / image.height - 520 / 300) > 0.03) throw new Error(`50% 后比例失真：${JSON.stringify(image)}`);
await page.evaluate(() => {
  const button = [...document.querySelectorAll(".image-size")].find((item) => item.textContent === "25%");
  if (button instanceof HTMLElement) button.click();
});
await sleep(300);
doc = await json();
image = imageNode(doc)?.attrs;
if (Math.abs(image.width - Math.round(textWidth * 0.25)) > 3) throw new Error(`25% 宽度不正确：${image.width}`);
await page.evaluate(() => {
  const button = [...document.querySelectorAll(".image-size")].find((item) => item.textContent === "原始");
  if (button instanceof HTMLElement) button.click();
});
await sleep(300);
doc = await json();
image = imageNode(doc)?.attrs;
if (image.width || image.height) throw new Error(`恢复原始尺寸失败：${JSON.stringify(image)}`);
await page.evaluate(() => {
  const button = [...document.querySelectorAll(".image-size")].find((item) => item.textContent === "50%");
  if (button instanceof HTMLElement) button.click();
});
await sleep(300);
await page.evaluate(() => {
  const button = [...document.querySelectorAll(".align-toggle button")].find((item) => item.textContent === "左");
  if (button instanceof HTMLElement) button.click();
});
await sleep(250);
doc = await json();
if (imageNode(doc)?.attrs?.align !== "left") throw new Error(`图片左对齐未写入：${JSON.stringify(imageNode(doc)?.attrs)}`);
await page.evaluate(() => {
  const button = [...document.querySelectorAll(".align-toggle button")].find((item) => item.textContent === "中");
  if (button instanceof HTMLElement) button.click();
});
await sleep(250);
doc = await json();
if (imageNode(doc)?.attrs?.align !== "center") throw new Error(`图片居中未写入：${JSON.stringify(imageNode(doc)?.attrs)}`);
image = imageNode(doc)?.attrs;
await page.screenshot({ path: path.join(out, "963-image-panel.png") });
console.log("IMAGE WIDTH", JSON.stringify({ width: image.width, height: image.height, textWidth }));

if (await page.$(".image-pop")) {
  await page.evaluate(() => document.querySelector(".fmt-anchor .tool-btn.active")?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
}
await sleep(120);
const html = await page.evaluate(async (target) => await window.__penna.exportHtmlTo(target), htmlPath);
await sleep(300);
const htmlText = fs.readFileSync(htmlPath, "utf8");
if (!htmlText.includes('colspan="2"')) throw new Error("HTML 导出没有保留 colspan=2");
if (htmlText.includes("column-resize-handle")) throw new Error("HTML 导出残留列宽拖拽手柄");
if (!htmlText.includes(`width="${image.width}"`)) throw new Error(`HTML 导出没有保留图片宽度 ${image.width}`);
if (!htmlText.includes('data-align="center"')) throw new Error("HTML 导出没有保留图片居中");
console.log("HTML EXPORT", JSON.stringify({ bytes: htmlText.length, colspan: true, handle: false }));

const docx = await page.evaluate(async (target) => await window.__penna.exportDocx(target), docxPath);
await sleep(1200);
const notice = await page.evaluate(() => window.__penna.docxNotice());
if (!docx || !fs.existsSync(docxPath)) throw new Error("docx 导出失败");
console.log("DOCX EXPORT", JSON.stringify({ ok: docx, bytes: fs.statSync(docxPath).size, notice }));

const input = await page.$(".hidden-file");
if (!input) throw new Error("缺少图片文件入口");
const imageCount = (await json()).content.filter((node) => node.type === "image").length;
await input.uploadFile(sample);
await sleep(1500);
doc = await json();
const images = doc.content.filter((node) => node.type === "image");
if (images.length !== imageCount + 1) throw new Error(`插入图片没有新增节点：${imageCount} → ${images.length}`);
const inserted = images.find((node) => node.attrs?.alt === "sample-image")?.attrs;
if (!inserted || inserted.width > textWidth) throw new Error(`新插入图片未按版心限宽：${JSON.stringify(inserted)}`);
if (Math.abs(inserted.width / inserted.height - 520 / 300) > 0.03) throw new Error(`新插入图片比例失真：${JSON.stringify(inserted)}`);
console.log("IMAGE INSERT", JSON.stringify({ width: inserted.width, height: inserted.height, textWidth }));

await page.setViewport({ width: 900, height: 620, deviceScaleFactor: 1 });
await sleep(500);
await page.evaluate(() => document.querySelector(".penna-prose table")?.scrollIntoView({ block: "center" }));
await sleep(300);
points = await cellPoints();
await page.mouse.click(points[0].x, points[0].y);
await sleep(200);
await openTable();
const menuBox = await page.evaluate(() => {
  const node = document.querySelector(".table-pop");
  if (!node) return null;
  const rect = node.getBoundingClientRect();
  return { left: rect.left, right: rect.right, bottom: rect.bottom, width: rect.width };
});
if (!menuBox || menuBox.right > 900 || menuBox.bottom > 620) throw new Error(`900 表格菜单越界：${JSON.stringify(menuBox)}`);
await page.screenshot({ path: path.join(out, "964-table-900.png") });

await page.setViewport({ width: 1280, height: 820, deviceScaleFactor: 1 });
await sleep(400);
const secondImagePoint = await page.evaluate(() => {
  const nodes = [...document.querySelectorAll(".penna-prose img.doc-image")];
  const rect = nodes.at(-1)?.getBoundingClientRect();
  return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null;
});
await page.mouse.click(secondImagePoint.x, secondImagePoint.y);
await sleep(200);
await page.evaluate(() => {
  const button = [...document.querySelectorAll(".tool-btn")].find((item) => item.title === "图片设置");
  if (button instanceof HTMLElement) button.click();
});
await sleep(250);
await page.screenshot({ path: path.join(out, "965-image-inserted.png") });

await page.setViewport({ width: 900, height: 620, deviceScaleFactor: 1 });
await sleep(400);
await page.evaluate(() => {
  const images = [...document.querySelectorAll(".penna-prose img.doc-image")];
  images.at(-1)?.scrollIntoView({ block: "center" });
});
await sleep(250);
const imagePoint900 = await page.evaluate(() => {
  const nodes = [...document.querySelectorAll(".penna-prose img.doc-image")];
  const rect = nodes.at(-1)?.getBoundingClientRect();
  return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null;
});
await page.mouse.click(imagePoint900.x, imagePoint900.y);
await sleep(200);
await page.evaluate(() => {
  const button = [...document.querySelectorAll(".tool-btn")].find((item) => item.title === "图片设置");
  if (button instanceof HTMLElement) button.click();
});
await sleep(250);
const imageBox = await page.evaluate(() => {
  const node = document.querySelector(".image-pop");
  if (!node) return null;
  const rect = node.getBoundingClientRect();
  return { left: rect.left, right: rect.right, bottom: rect.bottom, width: rect.width };
});
console.log("IMAGE 900", JSON.stringify(imageBox));
if (!imageBox || imageBox.right > 900 || imageBox.bottom > 620) throw new Error(`900 图片面板越界：${JSON.stringify(imageBox)}`);
await page.screenshot({ path: path.join(out, "966-image-900.png") });

console.log("ERRORS", JSON.stringify(errors));
if (errors.length) throw new Error(`控制台错误：${errors.join(" | ")}`);
console.log("M6 TABLE IMAGE E2E OK");
await browser.disconnect();
