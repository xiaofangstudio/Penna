import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const review = path.resolve(root, "..", "Review-suite");
const cdp = process.env.PENNA_CDP || "9479";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const png = await sharp({
  create: { width: 520, height: 300, channels: 3, background: { r: 226, g: 238, b: 246 } },
})
  .composite([
    {
      input: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="520" height="300"><rect x="16" y="16" width="488" height="268" rx="18" fill="#3f7ea6"/><text x="260" y="160" font-family="Georgia,serif" font-size="54" fill="#ffffff" text-anchor="middle">PENNA OPACITY</text><text x="260" y="205" font-family="sans-serif" font-size="18" fill="#dbeef8" text-anchor="middle">图片不透明度 40%</text></svg>',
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
await sleep(1000);
await page.evaluate((imageSrc) => {
  window.__penna.editor.setDocument({
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "图片不透明度测试：下面这张图设为 40%，正文与页面底色应能透出。" }] },
      { type: "image", attrs: { src: imageSrc, width: 420, height: 242, opacity: 40 } },
      { type: "paragraph", content: [{ type: "text", text: "图片后面的文字依然清晰；导出 docx 后由 Word 按 40% 透明度显示，不改变图片尺寸。" }] },
    ],
  });
  window.__penna.editor.focus("end");
}, src);
await sleep(900);
const selected = await page.evaluate(() => window.__penna.editor.selectImage());
await sleep(400);
const setting = await page.$('.fmt-anchor button[title="图片设置"]');
if (setting) await setting.click();
await sleep(500);
const info = await page.evaluate(() => {
  const node = window.__penna.editor.getJSON().content.find((item) => item.type === "image");
  const image = document.querySelector("img.doc-image");
  const range = document.querySelector(".image-opacity-range");
  return {
    attrs: node?.attrs,
    computedOpacity: getComputedStyle(image).opacity,
    dataOpacity: image.getAttribute("data-opacity"),
    slider: range ? { value: range.value, min: range.min, max: range.max } : null,
    label: document.querySelector(".image-opacity-value")?.textContent,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  };
});
await page.screenshot({ path: path.join(review, "penna-opacity.png") });
const exported = path.join(review, "penna-opacity.docx").replaceAll("\\", "/");
fs.rmSync(exported, { force: true });
const saved = await page.evaluate(async (target) => window.__penna.exportDocx(target), exported);
await sleep(700);
console.log(JSON.stringify({ selected, info, saved, exists: fs.existsSync(exported), errors }, null, 2));
await browser.disconnect();
