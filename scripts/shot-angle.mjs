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
  create: { width: 560, height: 340, channels: 3, background: { r: 236, g: 241, b: 235 } },
})
  .composite([
    {
      input: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="560" height="340"><rect x="12" y="12" width="536" height="316" rx="10" fill="#fbfdf8"/><rect x="38" y="40" width="484" height="174" rx="8" fill="#2E6B4F"/><text x="280" y="124" font-family="Georgia,serif" font-size="40" fill="#ffffff" text-anchor="middle">TILT 15°</text><text x="280" y="160" font-family="sans-serif" font-size="15" fill="#d9efe4" text-anchor="middle">微调角度 · 不重采样像素</text><path d="M60 250 H500" stroke="#B03A2E" stroke-width="4"/><path d="M80 280 H480" stroke="#A67C00" stroke-width="10" stroke-dasharray="24 12"/><text x="280" y="312" font-family="sans-serif" font-size="12" fill="#7b8e84" text-anchor="middle">docx rot = 900000</text></svg>',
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
      { type: "paragraph", content: [{ type: "text", text: "图片微调角度测试：15° 只做画布旋转，不改像素、不影响排版。" }] },
      { type: "image", attrs: { src: imageSrc, width: 440, height: 267, align: "center", wrap: "inline", borderWidth: 2, borderColor: "#0E7C6B", shadow: 1 } },
      { type: "paragraph", content: [{ type: "text", text: "docx 写 a:xfrm rot=900000，重新导入应还原 15°。" }] },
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
  return { transform: getComputedStyle(image).transform, angle: image.getAttribute("data-angle") };
});
await page.$eval('input[aria-label="图片微调角度"]', (input) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  setter.call(input, "15");
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
});
await sleep(700);

const after = await page.evaluate(() => {
  const node = window.__penna.editor.getJSON().content.find((item) => item.type === "image");
  const image = document.querySelector("img.doc-image");
  return {
    attrs: { width: node?.attrs.width, height: node?.attrs.height, angle: node?.attrs.angle },
    transform: getComputedStyle(image).transform,
    dataAngle: image.getAttribute("data-angle"),
    slider: document.querySelector('input[aria-label="图片微调角度"]')?.value,
    label: document.querySelector(".image-angle strong")?.textContent,
    popScroll: document.querySelector(".image-pop") ? { height: document.querySelector(".image-pop").clientHeight, scroll: document.querySelector(".image-pop").scrollHeight } : null,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  };
});
await page.screenshot({ path: path.join(review, "penna-angle.png") });

const exported = path.join(review, "penna-angle.docx").replaceAll("\\", "/");
fs.rmSync(exported, { force: true });
const saved = await page.evaluate(async (target) => window.__penna.exportDocx(target), exported);
await sleep(700);
console.log(JSON.stringify({ before, after, saved, exists: fs.existsSync(exported), errors }, null, 2));
await browser.disconnect();
