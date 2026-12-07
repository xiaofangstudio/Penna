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
  create: { width: 560, height: 360, channels: 3, background: { r: 243, g: 237, b: 230 } },
})
  .composite([
    {
      input: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="560" height="360"><rect x="12" y="12" width="536" height="336" rx="10" fill="#f7f1e8"/><rect x="36" y="36" width="488" height="200" rx="8" fill="#2E6B4F"/><text x="280" y="120" font-family="Georgia,serif" font-size="42" fill="#ffffff" text-anchor="middle">BORDER 5</text><text x="280" y="160" font-family="sans-serif" font-size="16" fill="#d9efe4" text-anchor="middle">五档边框 + 砖红重阴影</text><circle cx="140" cy="288" r="26" fill="#B03A2E"/><circle cx="220" cy="288" r="26" fill="#A67C00"/><circle cx="300" cy="288" r="26" fill="#1F4E79"/><circle cx="380" cy="288" r="26" fill="#0E7C6B"/></svg>',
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
      { type: "paragraph", content: [{ type: "text", text: "图片边框与阴影测试：5px 边框、砖红重阴影应同时生效并写入 docx。" }] },
      { type: "image", attrs: { src: imageSrc, width: 460, height: 296, align: "center", wrap: "inline", borderWidth: 0, borderColor: "#2E6B4F", shadow: 0, radius: 0 } },
      { type: "paragraph", content: [{ type: "text", text: "砖红阴影导出为 srgbClr=B03A2E，重新导入应还原。" }] },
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
  return {
    borderWidth: getComputedStyle(image).borderTopWidth,
    boxShadow: getComputedStyle(image).boxShadow,
    shadowColor: image.getAttribute("data-shadow-color"),
  };
});

await page.$$eval(".image-border button", (buttons) => {
  const target = buttons.find((button) => button.textContent.trim() === "5px");
  if (target) target.click();
});
await sleep(300);
await page.$$eval(".image-shadow button", (buttons) => {
  const target = buttons.find((button) => button.textContent.trim() === "重");
  if (target) target.click();
});
await sleep(300);
await page.$$eval(".image-shadow-colors button", (buttons) => {
  const target = buttons.find((button) => button.getAttribute("title") === "阴影颜色：砖红");
  if (target) target.click();
});
await sleep(650);

const after = await page.evaluate(() => {
  const node = window.__penna.editor.getJSON().content.find((item) => item.type === "image");
  const image = document.querySelector("img.doc-image");
  return {
    attrs: node?.attrs,
    borderWidth: getComputedStyle(image).borderTopWidth,
    borderColor: getComputedStyle(image).borderTopColor,
    boxShadow: getComputedStyle(image).boxShadow,
    dataShadow: image.getAttribute("data-shadow"),
    dataShadowColor: image.getAttribute("data-shadow-color"),
    activeBorder: [...document.querySelectorAll(".image-border button")].find((button) => button.classList.contains("active"))?.textContent,
    activeShadow: [...document.querySelectorAll(".image-shadow button")].find((button) => button.classList.contains("active"))?.textContent,
    activeColor: [...document.querySelectorAll(".image-shadow-colors button")].find((button) => button.classList.contains("active"))?.getAttribute("title"),
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  };
});
await page.screenshot({ path: path.join(review, "penna-shadow.png") });

const exported = path.join(review, "penna-shadow.docx").replaceAll("\\", "/");
fs.rmSync(exported, { force: true });
const saved = await page.evaluate(async (target) => window.__penna.exportDocx(target), exported);
await sleep(700);
console.log(JSON.stringify({ before, after, saved, exists: fs.existsSync(exported), errors }, null, 2));
await browser.disconnect();
