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
  create: { width: 640, height: 420, channels: 3, background: { r: 236, g: 241, b: 246 } },
})
  .composite([
    {
      input: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2f6f8f"/><stop offset="1" stop-color="#183d57"/></linearGradient></defs><rect x="20" y="20" width="600" height="380" rx="20" fill="url(#g)"/><circle cx="520" cy="100" r="46" fill="#f2c14e" opacity="0.85"/><text x="320" y="220" font-family="Georgia,serif" font-size="52" fill="#ffffff" text-anchor="middle">BORDER COLOR</text><text x="320" y="262" font-family="sans-serif" font-size="18" fill="#cfe6f2" text-anchor="middle">边框颜色与阴影</text></svg>',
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
      { type: "paragraph", content: [{ type: "text", text: "图片边框测试：边框颜色与阴影应同时作用于画布和导出的 docx。" }] },
      { type: "image", attrs: { src: imageSrc, width: 460, height: 302, align: "right", wrap: "inline", borderWidth: 3, borderColor: "#1F4E79", shadow: 2 } },
      { type: "paragraph", content: [{ type: "text", text: "边框颜色可独立选择，阴影分无、轻、重三档；换图与透明度设置不受影响。" }] },
    ],
  });
  window.__penna.editor.focus("end");
}, src);
await sleep(800);
const selected = await page.evaluate(() => window.__penna.editor.selectImage());
await sleep(400);
const setting = await page.$('.fmt-anchor button[title="图片设置"]');
if (setting) await setting.click();
await sleep(500);

const initial = await page.evaluate(() => {
  const image = document.querySelector("img.doc-image");
  return {
    boxShadow: getComputedStyle(image).boxShadow,
    colors: document.querySelectorAll(".image-colors button").length,
    activeColor: document.querySelector(".image-colors button.active")?.getAttribute("title"),
    activeShadow: [...document.querySelectorAll(".image-shadow button")].find((item) => item.classList.contains("active"))?.textContent,
  };
});

await page.$eval('.image-colors button[title="边框颜色：砖红"]', (button) => button.click());
await sleep(350);
await page.$$eval(".image-shadow button", (buttons) => {
  const light = buttons.find((item) => item.textContent.trim() === "轻");
  if (light) light.click();
});
await sleep(350);
const lightShadow = await page.evaluate(() => getComputedStyle(document.querySelector("img.doc-image")).boxShadow);
await page.$$eval(".image-shadow button", (buttons) => {
  const heavy = buttons.find((item) => item.textContent.trim() === "重");
  if (heavy) heavy.click();
});
await sleep(450);

const after = await page.evaluate(() => {
  const node = window.__penna.editor.getJSON().content.find((item) => item.type === "image");
  const image = document.querySelector("img.doc-image");
  return {
    attrs: node?.attrs,
    boxShadow: getComputedStyle(image).boxShadow,
    activeColor: document.querySelector(".image-colors button.active")?.getAttribute("title"),
    activeShadow: [...document.querySelectorAll(".image-shadow button")].find((item) => item.classList.contains("active"))?.textContent,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  };
});
await page.screenshot({ path: path.join(review, "penna-border-color.png") });

const exported = path.join(review, "penna-border-color.docx").replaceAll("\\", "/");
fs.rmSync(exported, { force: true });
const saved = await page.evaluate(async (target) => window.__penna.exportDocx(target), exported);
await sleep(700);
console.log(JSON.stringify({ selected, initial, lightShadow, after, saved, exists: fs.existsSync(exported), errors }, null, 2));
await browser.disconnect();
