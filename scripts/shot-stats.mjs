import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const review = path.resolve(root, "..", "Review-suite");
const cdp = process.env.PENNA_CDP || "9483";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const png = await sharp({
  create: { width: 420, height: 220, channels: 3, background: { r: 232, g: 240, b: 247 } },
})
  .composite([
    {
      input: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="420" height="220"><rect x="10" y="10" width="400" height="200" rx="8" fill="#1F4E79"/><text x="210" y="110" font-family="Georgia,serif" font-size="30" fill="#ffffff" text-anchor="middle">STATS</text><text x="210" y="144" font-family="sans-serif" font-size="13" fill="#cfe4f4" text-anchor="middle">字数 · 段落 · 图片 · 表格</text></svg>',
      ),
      top: 0,
      left: 0,
    },
  ])
  .png()
  .toBuffer();
const src = `data:image/png;base64,${png.toString("base64")}`;

const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${cdp}`, defaultViewport: null });
const pages = await browser.pages();
const page = pages.find((item) => item.url().includes("tauri.localhost") || item.url().includes("1422")) || pages[0];
const errors = [];
page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
page.on("pageerror", (error) => errors.push(error.stack || String(error)));
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.5 });
await page.bringToFront();
await sleep(700);
await page.evaluate(() => {
  const api = window.__penna;
  if (api.state().phase === "welcome") api.newDocument();
});
for (let tick = 0; tick < 20; tick += 1) {
  const ready = await page.evaluate(() => window.__penna?.state?.().phase === "editor" && Boolean(window.__penna?.editor));
  if (ready) break;
  await sleep(300);
}
await sleep(1200);
const doc = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "文档统计验收" }] },
    { type: "paragraph", content: [{ type: "text", text: "Penna 字数统计面板验收：中文、English 与 123。" }] },
    { type: "paragraph", content: [{ type: "text", text: "第二段用于核对段落数与计空格字符数。" }] },
    { type: "image", attrs: { src, width: 300, height: 157, align: "center", wrap: "inline" } },
    {
      type: "table",
      content: [
        { type: "tableRow", content: [
          { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "指标" }] }] },
          { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "值" }] }] },
        ] },
        { type: "tableRow", content: [
          { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "图片" }] }] },
          { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "1" }] }] },
        ] },
      ],
    },
    { type: "paragraph", content: [{ type: "text", text: "结尾段落。" }] },
  ],
};
await page.evaluate((payload) => {
  window.__penna.editor.setDocument(payload);
  window.__penna.editor.focus("end");
}, doc);
await sleep(1200);
const firstLine = await page.evaluate(() => {
  const p = document.querySelector(".ProseMirror p");
  const r = p?.getBoundingClientRect();
  return r ? { x: r.left + 6, y: r.top + r.height / 2, x2: r.right - 6 } : null;
});
if (firstLine) {
  await page.mouse.move(firstLine.x, firstLine.y);
  await page.mouse.down();
  await page.mouse.move(firstLine.x2, firstLine.y, { steps: 12 });
  await page.mouse.up();
}
await sleep(600);

const toggle = await page.$(".status-stat");
if (toggle) await toggle.click();
await sleep(500);
const open = await page.evaluate(() => {
  const pop = document.querySelector(".stats-pop");
  return {
    exists: !!pop,
    title: pop?.querySelector(".stats-head strong")?.textContent,
    rows: pop ? [...pop.querySelectorAll(".stats-grid > div")].map((row) => [row.querySelector("dt")?.textContent, row.querySelector("dd")?.textContent]) : [],
    selection: pop?.querySelector(".stats-selection")?.textContent,
    status: document.querySelector(".status-stat")?.textContent?.trim(),
    selectionStatus: document.querySelector(".status-selection")?.textContent,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  };
});
await page.screenshot({ path: path.join(review, "penna-stats.png") });

const closed = await page.evaluate(() => {
  document.querySelector(".stats-head button")?.click();
  return true;
});
await sleep(450);
const closedNow = await page.evaluate(() => !document.querySelector(".stats-pop"));
console.log(JSON.stringify({ open, closed, closedNow, errors }, null, 2));
await browser.disconnect();
