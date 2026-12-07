import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const review = path.resolve(root, "..", "Review-suite");
const cdp = process.env.PENNA_CDP || "9483";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const png = await sharp({
  create: { width: 560, height: 360, channels: 3, background: { r: 237, g: 242, b: 247 } },
})
  .composite([
    {
      input: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="560" height="360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2f6f8f"/><stop offset="1" stop-color="#173f59"/></linearGradient></defs><rect x="14" y="14" width="532" height="332" rx="12" fill="url(#g)"/><text x="280" y="178" font-family="Georgia,serif" font-size="48" fill="#ffffff" text-anchor="middle">ROUND 18</text><text x="280" y="218" font-family="sans-serif" font-size="16" fill="#cfe6f2" text-anchor="middle">圆角与边框阴影叠加</text></svg>',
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
await sleep(900);
await page.evaluate((imageSrc) => {
  window.__penna.editor.setDocument({
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "图片圆角测试：18px 圆角、3px 靛蓝边框、轻阴影应同时生效。" }] },
      { type: "image", attrs: { src: imageSrc, width: 460, height: 296, align: "center", wrap: "inline", borderWidth: 3, borderColor: "#1F4E79", shadow: 1, radius: 0 } },
      { type: "paragraph", content: [{ type: "text", text: "导出 docx 写 roundRect 与 adj，重新导入应还原圆角。" }] },
    ],
  });
  window.__penna.editor.focus("end");
}, src);
await sleep(800);
await page.evaluate(() => window.__penna.editor.selectImage());
await sleep(350);
const setting = await page.$('.fmt-anchor button[title="图片设置"]');
if (setting && !(await page.$(".image-pop"))) await setting.click();
await sleep(450);

const before = await page.evaluate(() => {
  const image = document.querySelector("img.doc-image");
  return { radius: getComputedStyle(image).borderRadius, style: image.getAttribute("style"), dataRadius: image.getAttribute("data-radius") };
});
await page.$$eval(".image-radius button", (buttons) => {
  const target = buttons.find((button) => button.textContent.trim() === "大圆角");
  if (target) target.click();
});
await sleep(600);
const after = await page.evaluate(() => {
  const node = window.__penna.editor.getJSON().content.find((item) => item.type === "image");
  const image = document.querySelector("img.doc-image");
  return {
    attrs: node?.attrs,
    radius: getComputedStyle(image).borderRadius,
    boxShadow: getComputedStyle(image).boxShadow,
    dataRadius: image.getAttribute("data-radius"),
    active: [...document.querySelectorAll(".image-radius button")].find((button) => button.classList.contains("active"))?.textContent,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  };
});
await page.screenshot({ path: path.join(review, "penna-radius.png") });

const exported = path.join(review, "penna-radius.docx").replaceAll("\\", "/");
fs.rmSync(exported, { force: true });
const saved = await page.evaluate(async (target) => window.__penna.exportDocx(target), exported);
await sleep(700);
console.log(JSON.stringify({ before, after, saved, exists: fs.existsSync(exported), errors }, null, 2));
await browser.disconnect();
