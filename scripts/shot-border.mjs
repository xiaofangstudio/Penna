import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const review = path.resolve(root, "..", "Review-suite");
fs.mkdirSync(review, { recursive: true });
const cdp = process.env.PENNA_CDP || "9479";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const png = await sharp({
  create: { width: 520, height: 300, channels: 3, background: { r: 238, g: 244, b: 255 } },
})
  .composite([
    {
      input: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="520" height="300"><rect x="18" y="18" width="484" height="264" fill="#2f6f9f"/><text x="260" y="150" font-family="Georgia,serif" font-size="50" fill="#ffffff" text-anchor="middle">PENNA</text><text x="260" y="195" font-family="sans-serif" font-size="18" fill="#dbe8f7" text-anchor="middle">图片边框 3pt</text></svg>',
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
if (!page) throw new Error("找不到 Penna 页面");
const errors = [];
page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
page.on("pageerror", (error) => errors.push(error.stack || String(error)));
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.5 });
await page.bringToFront();
await sleep(800);

await page.evaluate(() => {
  const api = window.__penna;
  if (!api) throw new Error("__penna 未就绪");
  if (api.state().phase === "welcome") api.newDocument();
});
await sleep(1200);

await page.evaluate((imageSrc) => {
  window.__penna.editor.setDocument({
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "图片边框测试：下面这张图使用 3pt 深色边框。" }] },
      { type: "image", attrs: { src: imageSrc, width: 260, height: 150, borderWidth: 3 } },
      { type: "paragraph", content: [{ type: "text", text: "边框只包住图片本身，不改变图片宽高，也不挤动正文；导出 docx 后由 Word 按 3pt 描边。再补一段文字确认页面保持整行宽度，没有横向滚动条。" }] },
    ],
  });
  window.__penna.editor.focus("end");
}, src);
await sleep(1000);

const img = await page.$("img.doc-image");
if (!img) throw new Error("图片未渲染");
const before = await page.evaluate(() => {
  const image = document.querySelector("img.doc-image");
  return { shadow: getComputedStyle(image).boxShadow, borderWidth: image.getAttribute("data-border-width") };
});
await img.click();
await sleep(500);
const setting = await page.$('.fmt-anchor button[title="图片设置"]');
if (!setting) throw new Error("图片设置按钮未出现");
await setting.click();
await sleep(500);
await page.screenshot({ path: path.join(review, "penna-border-popover.png") });

const borderButton = await page.evaluateHandle(() =>
  [...document.querySelectorAll(".image-pop .image-border button")].find((item) => item.textContent?.trim() === "粗"),
);
if (!borderButton.asElement()) throw new Error("粗边框按钮未出现");
await borderButton.asElement().click();
await sleep(600);
await page.mouse.click(1180, 780);
await page.evaluate(() => document.activeElement?.blur());
await sleep(500);

const info = await page.evaluate(() => {
  const node = window.__penna.editor.getJSON().content.find((item) => item.type === "image");
  const image = document.querySelector("img.doc-image");
  const rect = image?.getBoundingClientRect();
  return {
    attrs: node?.attrs,
    borderWidth: image?.getAttribute("data-border-width"),
    shadow: image ? getComputedStyle(image).boxShadow : null,
    imageRect: rect ? { width: Math.round(rect.width), height: Math.round(rect.height) } : null,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  };
});
await page.screenshot({ path: path.join(review, "penna-border-wrap.png") });

const exported = path.join(review, "penna-border.docx").replaceAll("\\", "/");
fs.rmSync(exported, { force: true });
const saved = await page.evaluate(async (target) => window.__penna.exportDocx(target), exported);
await sleep(800);
console.log(JSON.stringify({ before, info, saved, errors, exported, exists: fs.existsSync(exported) }, null, 2));
await browser.disconnect();
