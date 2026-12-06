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
  create: { width: 480, height: 300, channels: 3, background: { r: 59, g: 91, b: 219 } },
})
  .composite([
    {
      input: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><rect x="20" y="20" width="440" height="260" fill="none" stroke="#ffffff" stroke-width="3"/><text x="240" y="150" font-family="Georgia,serif" font-size="52" fill="#ffffff" text-anchor="middle">PENNA</text><text x="240" y="192" font-family="sans-serif" font-size="18" fill="#dbe3ff" text-anchor="middle">四周环绕 · 浮动图片</text></svg>',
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
page.on("console", (message) => {
  if (message.type() === "error") errors.push(message.text());
});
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
      {
        type: "paragraph",
        content: [{ type: "text", text: "图片四周环绕测试" }],
      },
      {
        type: "image",
        attrs: { src: imageSrc, width: 240, height: 150, align: "left", wrap: "square" },
      },
      {
        type: "paragraph",
        content: [
          {
            type: "text",
            text: "这段正文应该从图片右侧开始排列，并在图片底边之后回到整行宽度。Penna 的环绕在编辑画布与导出的 docx 中保持一致：图片是浮动锚点，正文绕排在它的右侧。为了看清绕排效果，这里连续写几行文字，观察每一行的左边界是否被图片让开，以及图片下方的文字是否恢复通栏。",
          },
        ],
      },
      { type: "paragraph", content: [{ type: "text", text: "第二段继续验证：浮动图片不应把后续段落整体推到下一页，也不应产生横向滚动条。" }] },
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
await page.screenshot({ path: path.join(review, "penna-float-popover.png") });

const wrapButton = await page.evaluateHandle(() =>
  [...document.querySelectorAll(".image-pop .align-toggle button")].find((item) => item.textContent?.includes("四周环绕")),
);
if (!wrapButton.asElement()) throw new Error("四周环绕按钮未出现");
await wrapButton.asElement().click();
await sleep(800);
await page.mouse.click(1180, 760);
await page.evaluate(() => document.activeElement?.blur());
await sleep(400);
const info = await page.evaluate(() => {
  const node = window.__penna.editor.getJSON().content.find((item) => item.type === "image");
  const image = document.querySelector("img.doc-image");
  const rect = image?.getBoundingClientRect();
  return {
    attrs: node?.attrs,
    imageRect: rect ? { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) } : null,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  };
});
await page.screenshot({ path: path.join(review, "penna-float-wrap.png") });

const exported = path.join(review, "penna-float.docx").replaceAll("\\", "/");
fs.rmSync(exported, { force: true });
const saved = await page.evaluate(async (target) => window.__penna.exportDocx(target), exported);
await sleep(800);
console.log(JSON.stringify({ info, saved, errors, exported, exists: fs.existsSync(exported) }, null, 2));
await browser.disconnect();
