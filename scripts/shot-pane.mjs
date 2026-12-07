import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const review = path.resolve(root, "..", "Review-suite");
const cdp = process.env.PENNA_CDP || "9483";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function makeImage(title, start, end) {
  const png = await sharp({
    create: { width: 480, height: 300, channels: 3, background: { r: 238, g: 242, b: 246 } },
  })
    .composite([
      {
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${start}"/><stop offset="1" stop-color="${end}"/></linearGradient></defs><rect width="480" height="300" fill="url(#g)"/><circle cx="390" cy="72" r="38" fill="#f2c14e" opacity="0.8"/><text x="240" y="152" font-family="Georgia,serif" font-size="46" fill="#ffffff" text-anchor="middle">${title}</text><text x="240" y="190" font-family="sans-serif" font-size="15" fill="#d7e9f2" text-anchor="middle">select pane</text></svg>`,
        ),
        top: 0,
        left: 0,
      },
    ])
    .png()
    .toBuffer();
  return `data:image/png;base64,${png.toString("base64")}`;
}

const srcA = await makeImage("IMAGE A", "#2f6f8f", "#173f59");
const srcB = await makeImage("IMAGE B", "#7a4b2a", "#3c2413");
const srcC = await makeImage("IMAGE C", "#2f7a58", "#153d2c");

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
await page.evaluate(({ a, b, c }) => {
  window.__penna.editor.setDocument({
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "选择窗格测试：三张图片分别使用嵌入型、衬于文字下方和浮于文字上方。" }] },
      { type: "image", attrs: { src: a, width: 300, height: 188, align: "left", wrap: "inline" } },
      { type: "paragraph", content: [{ type: "text", text: "第二张图片衬于文字下方，正常情况下鼠标点击会被正文拦截，只能从选择窗格直接选中。" }] },
      { type: "image", attrs: { src: b, width: 320, height: 200, align: "center", wrap: "behind" } },
      { type: "paragraph", content: [{ type: "text", text: "第三张图片浮于文字上方，方便对照窗格中的层次标签。" }] },
      { type: "image", attrs: { src: c, width: 280, height: 175, align: "right", wrap: "front" } },
      { type: "paragraph", content: [{ type: "text", text: "窗格应显示 3 张图片，并能一键选中任意一张。" }] },
    ],
  });
  window.__penna.editor.focus("end");
}, { a: srcA, b: srcB, c: srcC });
await sleep(900);
await page.evaluate(() => window.__penna.editor.selectImage());
await sleep(400);
const setting = await page.$('.fmt-anchor button[title="图片设置"]');
if (setting && !(await page.$(".image-pop"))) await setting.click();
await sleep(450);
await page.$$eval(".image-tools-row button", (buttons) => {
  const target = buttons.find((button) => button.textContent.includes("选择窗格"));
  if (target) target.click();
});
await sleep(700);

const opened = await page.evaluate(() => ({
  pane: Boolean(document.querySelector(".image-pane")),
  count: document.querySelectorAll(".image-pane-list > button").length,
  labels: [...document.querySelectorAll(".image-pane-meta small")].map((item) => item.textContent),
  active: document.querySelector(".image-pane-list > button.active")?.textContent,
}));

await page.$$eval(".image-pane-list > button", (buttons) => buttons[1]?.click());
await sleep(650);
const selected = await page.evaluate(() => {
  const images = [...document.querySelectorAll("img.doc-image")];
  const active = document.querySelector(".image-pane-list > button.active");
  return {
    selectedFlags: images.map((image) => image.classList.contains("ProseMirror-selectednode")),
    activeText: active?.textContent,
    paneStillOpen: Boolean(document.querySelector(".image-pane")),
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    errors: [],
  };
});
selected.errors = errors;
await page.screenshot({ path: path.join(review, "penna-pane.png") });
await page.keyboard.press("Escape");
await sleep(350);
const closed = await page.evaluate(() => !document.querySelector(".image-pane"));
console.log(JSON.stringify({ opened, selected, closed, errors }, null, 2));
await browser.disconnect();
