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
  create: { width: 520, height: 300, channels: 3, background: { r: 226, g: 240, b: 233 } },
})
  .composite([
    {
      input: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="520" height="300"><rect x="16" y="16" width="488" height="268" rx="18" fill="#8fbf9f"/><text x="260" y="150" font-family="Georgia,serif" font-size="52" fill="#1f4d32" text-anchor="middle">PENNA LAYER</text><text x="260" y="198" font-family="sans-serif" font-size="18" fill="#1f4d32" text-anchor="middle">衬于文字下方 / 浮于文字上方</text></svg>',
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

const paragraph = "这一段正文会从图片上层穿过。Word 的衬于文字下方不占版面，文字照常按行距铺开，图片只作为背景层出现。这里再补几句，让覆盖范围足够宽，方便检查图片边缘与文字之间的层次关系。页面不能出现横向滚动条。";

const render = async (wrap) => {
  await page.evaluate(({ imageSrc, wrap, paragraph }) => {
    window.__penna.editor.setDocument({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "图片层次测试：图片居中浮在当前段落位置。" }] },
        { type: "image", attrs: { src: imageSrc, width: 430, height: 248, wrap, align: "center" } },
        { type: "paragraph", content: [{ type: "text", text: paragraph }] },
        { type: "paragraph", content: [{ type: "text", text: paragraph }] },
      ],
    });
    window.__penna.editor.focus("end");
  }, { imageSrc: src, wrap, paragraph });
  await sleep(1000);
};

await render("behind");
await page.screenshot({ path: path.join(review, "penna-layer-behind.png") });

const behindInfo = await page.evaluate(() => {
  const image = document.querySelector("img.doc-image");
  const style = getComputedStyle(image);
  const rect = image.getBoundingClientRect();
  const center = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  return {
    wrap: image.getAttribute("data-wrap"),
    position: style.position,
    zIndex: style.zIndex,
    transform: style.transform,
    rect: { left: Math.round(rect.left), top: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) },
    centerTag: center?.tagName,
    centerInsideImage: center === image,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  };
});

const selectedViaRibbon = await page.evaluate(() => window.__penna.editor.selectImage());
await sleep(500);
const setting = await page.$('.fmt-anchor button[title="图片设置"]');
if (setting) await setting.click();
await sleep(500);
await page.screenshot({ path: path.join(review, "penna-layer-popover.png") });
await page.evaluate(() => document.activeElement?.blur());
await page.mouse.click(1180, 800);
await sleep(300);

await render("front");
await page.screenshot({ path: path.join(review, "penna-layer-front.png") });
const frontInfo = await page.evaluate(() => {
  const image = document.querySelector("img.doc-image");
  const style = getComputedStyle(image);
  const rect = image.getBoundingClientRect();
  const center = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  return {
    wrap: image.getAttribute("data-wrap"),
    position: style.position,
    zIndex: style.zIndex,
    centerTag: center?.tagName,
    centerInsideImage: center === image,
  };
});

const exported = path.join(review, "penna-layer.docx").replaceAll("\\", "/");
fs.rmSync(exported, { force: true });
await render("behind");
const saved = await page.evaluate(async (target) => window.__penna.exportDocx(target), exported);
await sleep(800);
console.log(JSON.stringify({ behindInfo, frontInfo, saved, exists: fs.existsSync(exported), errors }, null, 2));
await browser.disconnect();
