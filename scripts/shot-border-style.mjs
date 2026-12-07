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
  create: { width: 560, height: 340, channels: 3, background: { r: 240, g: 244, b: 241 } },
})
  .composite([
    {
      input: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="560" height="340"><rect x="14" y="14" width="532" height="312" rx="10" fill="#f7fbf8"/><text x="280" y="104" font-family="Georgia,serif" font-size="40" fill="#204536" text-anchor="middle">DASHED 3</text><text x="280" y="140" font-family="sans-serif" font-size="15" fill="#587a69" text-anchor="middle">虚线边框 · 靛蓝 · 轻阴影</text><path d="M80 220 H480" stroke="#B03A2E" stroke-width="3" stroke-dasharray="12 8"/><path d="M80 252 H480" stroke="#1F4E79" stroke-width="3" stroke-dasharray="4 7"/><text x="280" y="296" font-family="sans-serif" font-size="12" fill="#7b8e84" text-anchor="middle">solid / dash / dot / double</text></svg>',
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
      { type: "paragraph", content: [{ type: "text", text: "图片边框线型测试：虚线、点线、双线三种非实线边框应写进 docx。" }] },
      { type: "image", attrs: { src: imageSrc, width: 460, height: 279, align: "center", wrap: "inline", borderWidth: 0, borderColor: "#1F4E79", shadow: 1, shadowColor: "#B03A2E", borderStyle: "solid" } },
      { type: "paragraph", content: [{ type: "text", text: "导出 docx 后 prstDash=dash，重新导入应还原 dashed。" }] },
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

await page.$$eval(".image-border-style button", (buttons) => {
  const target = buttons.find((button) => button.textContent.trim() === "虚线");
  if (target) target.click();
});
await sleep(300);
await page.$$eval(".image-border button", (buttons) => {
  const target = buttons.find((button) => button.textContent.trim() === "3px");
  if (target) target.click();
});
await sleep(650);

const after = await page.evaluate(() => {
  const node = window.__penna.editor.getJSON().content.find((item) => item.type === "image");
  const image = document.querySelector("img.doc-image");
  const style = getComputedStyle(image);
  return {
    attrs: node?.attrs,
    outline: `${style.outlineWidth} ${style.outlineStyle} ${style.outlineColor}`,
    boxShadow: style.boxShadow,
    dataStyle: image.getAttribute("data-border-style"),
    dataWidth: image.getAttribute("data-border-width"),
    activeStyle: [...document.querySelectorAll(".image-border-style button")].find((button) => button.classList.contains("active"))?.textContent,
    activeWidth: [...document.querySelectorAll(".image-border button")].find((button) => button.classList.contains("active"))?.textContent,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  };
});
await page.screenshot({ path: path.join(review, "penna-border-style.png") });

const exported = path.join(review, "penna-border-style.docx").replaceAll("\\", "/");
fs.rmSync(exported, { force: true });
const saved = await page.evaluate(async (target) => window.__penna.exportDocx(target), exported);
await sleep(700);
console.log(JSON.stringify({ after, saved, exists: fs.existsSync(exported), errors }, null, 2));
await browser.disconnect();
