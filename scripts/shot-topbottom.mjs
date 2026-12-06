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
  create: { width: 480, height: 300, channels: 3, background: { r: 226, g: 120, b: 54 } },
})
  .composite([
    {
      input: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><rect x="20" y="20" width="440" height="260" fill="none" stroke="#ffffff" stroke-width="3"/><text x="240" y="150" font-family="Georgia,serif" font-size="50" fill="#ffffff" text-anchor="middle">PENNA</text><text x="240" y="192" font-family="sans-serif" font-size="18" fill="#fff2e8" text-anchor="middle">上下型 · 独占一行</text></svg>',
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
      { type: "paragraph", content: [{ type: "text", text: "这段文字应该在图片上方，不能被图片挤到旁边。" }] },
      { type: "image", attrs: { src: imageSrc, width: 260, height: 162, wrap: "topAndBottom" } },
      { type: "paragraph", content: [{ type: "text", text: "图片之后的正文从下一行继续。上下型环绕让图片独占一行并居中，左右两侧不会排字；这样适合放横幅、示意图或需要完整露出的截图。这里多写几行，确认文字始终在图片下方，不会从图片左右两侧绕上来。" }] },
      { type: "paragraph", content: [{ type: "text", text: "第二段仍然保持整行宽度，页面不应出现横向滚动条。" }] },
    ],
  });
  window.__penna.editor.focus("end");
}, src);
await sleep(1000);

const img = await page.$("img.doc-image");
if (!img) throw new Error("图片未渲染");
await img.click();
await sleep(500);
const setting = await page.$('.fmt-anchor button[title="图片设置"]');
if (!setting) throw new Error("图片设置按钮未出现");
await setting.click();
await sleep(500);
await page.screenshot({ path: path.join(review, "penna-topbottom-popover.png") });

const wrapButton = await page.evaluateHandle(() =>
  [...document.querySelectorAll(".image-pop .align-toggle button")].find((item) => item.textContent?.includes("上下型")),
);
if (!wrapButton.asElement()) throw new Error("上下型按钮未出现");
await wrapButton.asElement().click();
await sleep(800);
await page.mouse.click(1180, 780);
await page.evaluate(() => document.activeElement?.blur());
await sleep(500);

const info = await page.evaluate(() => {
  const node = window.__penna.editor.getJSON().content.find((item) => item.type === "image");
  const image = document.querySelector("img.doc-image");
  const rect = image?.getBoundingClientRect();
  const style = image ? getComputedStyle(image) : null;
  return {
    attrs: node?.attrs,
    display: style?.display,
    imageRect: rect ? { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) } : null,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  };
});
await page.screenshot({ path: path.join(review, "penna-topbottom-wrap.png") });

const exported = path.join(review, "penna-topbottom.docx").replaceAll("\\", "/");
fs.rmSync(exported, { force: true });
const saved = await page.evaluate(async (target) => window.__penna.exportDocx(target), exported);
await sleep(800);
console.log(JSON.stringify({ info, saved, errors, exported, exists: fs.existsSync(exported) }, null, 2));
await browser.disconnect();
