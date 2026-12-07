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
  create: { width: 640, height: 420, channels: 3, background: { r: 233, g: 239, b: 244 } },
})
  .composite([
    {
      input: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2f6f8f"/><stop offset="1" stop-color="#183d57"/></linearGradient></defs><rect x="20" y="20" width="600" height="380" rx="20" fill="url(#g)"/><circle cx="520" cy="100" r="46" fill="#f2c14e" opacity="0.85"/><text x="320" y="208" font-family="Georgia,serif" font-size="50" fill="#ffffff" text-anchor="middle">CROP 16:9</text><text x="320" y="252" font-family="sans-serif" font-size="18" fill="#cfe6f2" text-anchor="middle">右下取景 · 像素级裁剪</text><text x="320" y="382" font-family="sans-serif" font-size="14" fill="#9fc3d6" text-anchor="middle">bottom edge marker</text></svg>',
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
      { type: "paragraph", content: [{ type: "text", text: "图片裁剪测试：选择 16:9 比例与右下取景，画布和导出的 docx 都应只保留裁切后的像素。" }] },
      { type: "image", attrs: { src: imageSrc, width: 460, height: 302, align: "center", wrap: "inline" } },
      { type: "paragraph", content: [{ type: "text", text: "裁剪完成后仍可撤销；宽度保持 460px，高度按 16:9 重算。" }] },
    ],
  });
  window.__penna.editor.focus("end");
}, src);
await sleep(800);
await page.evaluate(() => window.__penna.editor.selectImage());
await sleep(400);
const setting = await page.$('.fmt-anchor button[title="图片设置"]');
if (setting && !(await page.$(".image-pop"))) await setting.click();
await sleep(500);
await page.$$eval(".image-tools-row button", (buttons) => {
  const target = buttons.find((button) => button.textContent.includes("裁剪图片"));
  if (target) target.click();
});
await sleep(500);

const opened = await page.evaluate(() => {
  const card = document.querySelector(".image-crop-card");
  const frame = document.querySelector(".image-crop-frame");
  return {
    open: Boolean(card),
    ratios: document.querySelectorAll(".image-crop-ratios button").length,
    anchors: document.querySelectorAll(".image-crop-anchors button").length,
    frame: frame ? { width: getComputedStyle(frame).width, height: getComputedStyle(frame).height } : null,
    source: document.querySelector(".image-crop-source")?.textContent,
  };
});

await page.$$eval(".image-crop-ratios button", (buttons) => {
  const target = buttons.find((button) => button.textContent.trim() === "16:9");
  if (target) target.click();
});
await page.$$eval(".image-crop-anchors button", (buttons) => buttons[8]?.click());
await sleep(500);
const preview = await page.evaluate(() => {
  const frame = document.querySelector(".image-crop-frame");
  const image = frame?.querySelector("img");
  return {
    frame: frame ? { width: getComputedStyle(frame).width, height: getComputedStyle(frame).height } : null,
    objectPosition: image ? getComputedStyle(image).objectPosition : null,
    activeRatio: document.querySelector(".image-crop-ratios button.active")?.textContent,
    activeAnchor: document.querySelector(".image-crop-anchors button.active")?.getAttribute("title"),
  };
});
await page.screenshot({ path: path.join(review, "penna-crop-modal.png") });

await page.$eval(".image-crop-actions .primary", (button) => button.click());
await sleep(1200);
const after = await page.evaluate(() => {
  const node = window.__penna.editor.getJSON().content.find((item) => item.type === "image");
  const image = document.querySelector("img.doc-image");
  return {
    attrs: node?.attrs,
    natural: image ? { width: image.naturalWidth, height: image.naturalHeight } : null,
    rendered: image ? { width: image.getBoundingClientRect().width, height: image.getBoundingClientRect().height } : null,
    modalClosed: !document.querySelector(".image-crop-card"),
    changed: node?.attrs?.src !== undefined && node?.attrs?.src?.length > 100,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  };
});
after.consoleErrors = errors;
await page.keyboard.press("Escape");
await sleep(450);
await page.screenshot({ path: path.join(review, "penna-crop-result.png") });

const exported = path.join(review, "penna-crop.docx").replaceAll("\\", "/");
fs.rmSync(exported, { force: true });
const saved = await page.evaluate(async (target) => window.__penna.exportDocx(target), exported);
await sleep(700);
console.log(JSON.stringify({ opened, preview, after, saved, exists: fs.existsSync(exported), errors }, null, 2));
await browser.disconnect();
