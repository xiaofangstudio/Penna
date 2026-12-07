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
  create: { width: 560, height: 360, channels: 3, background: { r: 238, g: 242, b: 246 } },
})
  .composite([
    {
      input: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="560" height="360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2f6f8f"/><stop offset="1" stop-color="#173f59"/></linearGradient></defs><rect x="18" y="18" width="524" height="324" rx="18" fill="url(#g)"/><text x="280" y="176" font-family="Georgia,serif" font-size="46" fill="#ffffff" text-anchor="middle">ALT TEXT</text><text x="280" y="216" font-family="sans-serif" font-size="16" fill="#cfe6f2" text-anchor="middle">图片说明随 docx 往返</text></svg>',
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
      { type: "paragraph", content: [{ type: "text", text: "图片替代文字测试：在图片设置里填写说明，导出 docx 写入 docPr 的 descr 与 title。" }] },
      { type: "image", attrs: { src: imageSrc, width: 460, height: 296, align: "center", wrap: "inline", alt: "" } },
      { type: "paragraph", content: [{ type: "text", text: "替代文字用于无障碍阅读，也会在 Word 的图片说明中显示。" }] },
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

const altText = "流程图：三角关系 & <A>";
await page.$eval(".image-alt-input", (input, value) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}, altText);
await sleep(500);
await page.click(".image-alt-input");
await page.keyboard.press("End");
await page.keyboard.type(" ALT");
await sleep(700);
const typing = await page.evaluate(() => ({
  value: document.querySelector(".image-alt-input")?.value,
  focused: document.activeElement === document.querySelector(".image-alt-input"),
}));
const after = await page.evaluate(() => {
  const node = window.__penna.editor.getJSON().content.find((item) => item.type === "image");
  const input = document.querySelector(".image-alt-input");
  return {
    alt: node?.attrs?.alt,
    inputValue: input?.value,
    inputFocused: document.activeElement === input,
    imageAlt: document.querySelector("img.doc-image")?.getAttribute("alt"),
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  };
});
await page.screenshot({ path: path.join(review, "penna-alt.png") });

const exported = path.join(review, "penna-alt.docx").replaceAll("\\", "/");
fs.rmSync(exported, { force: true });
const saved = await page.evaluate(async (target) => window.__penna.exportDocx(target), exported);
await sleep(700);
console.log(JSON.stringify({ typing, after, saved, exists: fs.existsSync(exported), errors }, null, 2));
await browser.disconnect();
