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
  create: { width: 560, height: 340, channels: 3, background: { r: 235, g: 240, b: 246 } },
})
  .composite([
    {
      input: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="560" height="340"><rect x="12" y="12" width="536" height="316" rx="10" fill="#f6f9fc"/><rect x="40" y="42" width="480" height="172" rx="8" fill="#1F4E79"/><text x="280" y="124" font-family="Georgia,serif" font-size="40" fill="#ffffff" text-anchor="middle">396 × 240</text><text x="280" y="158" font-family="sans-serif" font-size="15" fill="#cfe4f4" text-anchor="middle">精确尺寸 · 等比缩放</text><rect x="40" y="240" width="480" height="3" fill="#B03A2E"/><rect x="40" y="262" width="300" height="18" rx="4" fill="#A67C00"/><rect x="40" y="292" width="180" height="8" rx="3" fill="#7A8394"/></svg>',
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
      { type: "paragraph", content: [{ type: "text", text: "图片精确尺寸测试：宽 320 自动算高；改高也会反算宽。" }] },
      { type: "image", attrs: { src: imageSrc, width: 460, height: 279, align: "center", wrap: "inline", borderWidth: 0, shadow: 0 } },
      { type: "paragraph", content: [{ type: "text", text: "docx extent 应写 320 × 194 px 对应的 EMU。" }] },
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

const setNumber = async (label, value) => {
  await page.$$eval(".image-dim-field input", (inputs, target) => {
    const input = inputs.find((item) => item.getAttribute("aria-label") === target.label);
    if (!input) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(input, target.value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, { label, value: String(value) });
};
await setNumber("图片宽度像素", 320);
await sleep(600);
const locked = await page.evaluate(() => {
  const node = window.__penna.editor.getJSON().content.find((item) => item.type === "image");
  const inputs = [...document.querySelectorAll(".image-dim-field input")].map((input) => input.value);
  return { attrs: { width: node?.attrs.width, height: node?.attrs.height }, inputs, lock: document.querySelector(".image-size-lock")?.textContent };
});

await setNumber("图片高度像素", 240);
await sleep(600);
const free = await page.evaluate(() => {
  const node = window.__penna.editor.getJSON().content.find((item) => item.type === "image");
  const image = document.querySelector("img.doc-image");
  const inputs = [...document.querySelectorAll(".image-dim-field input")].map((input) => input.value);
  return {
    attrs: { width: node?.attrs.width, height: node?.attrs.height },
    inputs,
    css: image ? `${getComputedStyle(image).width} × ${getComputedStyle(image).height}` : null,
    lock: document.querySelector(".image-size-lock")?.textContent,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  };
});
await page.screenshot({ path: path.join(review, "penna-size.png") });

const exported = path.join(review, "penna-size.docx").replaceAll("\\", "/");
fs.rmSync(exported, { force: true });
const saved = await page.evaluate(async (target) => window.__penna.exportDocx(target), exported);
await sleep(700);
console.log(JSON.stringify({ locked, free, saved, exists: fs.existsSync(exported), errors }, null, 2));
await browser.disconnect();
