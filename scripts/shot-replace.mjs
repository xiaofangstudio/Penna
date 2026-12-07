import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const review = path.resolve(root, "..", "Review-suite");
const cdp = process.env.PENNA_CDP || "9479";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const makeImage = async (width, height, background, inner, label, sub) =>
  sharp({ create: { width, height, channels: 3, background } })
    .composite([
      {
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect x="16" y="16" width="${width - 32}" height="${height - 32}" rx="18" fill="${inner}"/><text x="${width / 2}" y="${height * 0.54}" font-family="Georgia,serif" font-size="46" fill="#ffffff" text-anchor="middle">${label}</text><text x="${width / 2}" y="${height * 0.69}" font-family="sans-serif" font-size="17" fill="#eaf5fb" text-anchor="middle">${sub}</text></svg>`,
        ),
        top: 0,
        left: 0,
      },
    ])
    .png()
    .toBuffer();

const original = await makeImage(520, 300, { r: 226, g: 238, b: 246 }, "#3f7ea6", "ORIGINAL IMAGE", "替换前 520×300");
const replacement = await makeImage(600, 420, { r: 244, g: 235, b: 221 }, "#a86b3f", "REPLACEMENT", "替换后 600×420");
const originalSrc = `data:image/png;base64,${original.toString("base64")}`;
const replacementPath = path.join(review, "penna-replace-source.png");
fs.writeFileSync(replacementPath, replacement);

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
      { type: "paragraph", content: [{ type: "text", text: "图片替换测试：换图后宽度、右对齐、四周环绕、边框与透明度都应保留。" }] },
      { type: "image", attrs: { src: imageSrc, width: 420, height: 242, align: "right", wrap: "square", borderWidth: 1, opacity: 40 } },
      { type: "paragraph", content: [{ type: "text", text: "替换只改图片内容，不改它在文档中的排版位置和设置。" }] },
    ],
  });
  window.__penna.editor.focus("end");
}, originalSrc);
await sleep(800);
const selected = await page.evaluate(() => window.__penna.editor.selectImage());
await sleep(400);
const setting = await page.$('.fmt-anchor button[title="图片设置"]');
if (setting) await setting.click();
await sleep(500);

const before = await page.evaluate(() => window.__penna.editor.getJSON().content.find((item) => item.type === "image")?.attrs);
const actions = await page.$$eval(".image-action", (items) => items.map((item) => item.textContent.trim()));
const input = await page.$(".image-replace-input");
await input.uploadFile(replacementPath);
await page.waitForFunction((oldSrc) => {
  const node = window.__penna.editor.getJSON().content.find((item) => item.type === "image");
  return node?.attrs?.src && node.attrs.src !== oldSrc;
}, { timeout: 6000 }, before.src);
await sleep(900);

const after = await page.evaluate(() => {
  const node = window.__penna.editor.getJSON().content.find((item) => item.type === "image");
  const image = document.querySelector("img.doc-image");
  return {
    attrs: node?.attrs,
    width: image?.width,
    height: image?.height,
    naturalWidth: image?.naturalWidth,
    naturalHeight: image?.naturalHeight,
    opacity: image ? getComputedStyle(image).opacity : null,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  };
});
await page.screenshot({ path: path.join(review, "penna-replace.png") });

const exported = path.join(review, "penna-replace.docx").replaceAll("\\", "/");
fs.rmSync(exported, { force: true });
const saved = await page.evaluate(async (target) => window.__penna.exportDocx(target), exported);
await sleep(700);
const exists = fs.existsSync(exported);

const removeButton = await page.$(".image-action.danger");
if (removeButton) await removeButton.click();
await sleep(500);
const remaining = await page.evaluate(() => window.__penna.editor.getJSON().content.filter((item) => item.type === "image").length);

console.log(JSON.stringify({ selected, actions, before, after, widthKept: after.attrs.width === before.width, heightChanged: after.attrs.height !== before.height, framingKept: after.attrs.align === before.align && after.attrs.wrap === before.wrap && after.attrs.borderWidth === before.borderWidth && after.attrs.opacity === before.opacity, saved, exists, remaining, errors }, null, 2));
fs.rmSync(replacementPath, { force: true });
await browser.disconnect();
