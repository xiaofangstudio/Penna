import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const root = process.cwd();
const out = path.join(root, "review-1.6");
fs.mkdirSync(out, { recursive: true });
const cdp = process.env.PENNA_CDP || "http://127.0.0.1:9462";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const browser = await puppeteer.connect({ browserURL: cdp, defaultViewport: null });
const page = (await browser.pages()).find((item) => item.url().includes("1422") || item.url().includes("tauri")) || (await browser.pages())[0];
await page.waitForFunction(() => Boolean(window.__penna), { timeout: 30000 });

async function dismissGuard() {
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll(".leave-modal button, .modal button")].find((b) => b.textContent?.trim() === "继续编辑");
    btn?.click();
  });
  await sleep(200);
}

// 1600 欢迎页（重载到干净欢迎态）
await page.reload({ waitUntil: "networkidle0" });
await sleep(1000);
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
await sleep(300);
await page.screenshot({ path: path.join(out, "1600-welcome.png") });

// 1600 编辑器
await page.evaluate(() => window.__penna.newDocument());
await sleep(500);
await page.evaluate((content) => window.__penna.editor.setDocument({ type: "doc", content }), [
  { type: "paragraph", content: [{ type: "text", text: "1.6 标题：格式修订、段落标记、内置样式与分节" }] },
  { type: "paragraph", content: [{ type: "text", text: "引用段：这一段套用 Quote 内置段落样式，导出写入 w:pStyle。" }] },
  { type: "paragraph", content: [{ type: "text", text: "列表段：这一段套用 ListParagraph 样式，与引用段区分。" }] },
]);
await sleep(400);
await dismissGuard();
await page.screenshot({ path: path.join(out, "1600-editor.png") });

// 900 欢迎页
await page.reload({ waitUntil: "networkidle0" });
await sleep(1000);
await page.setViewport({ width: 900, height: 760, deviceScaleFactor: 1 });
await sleep(300);
await page.screenshot({ path: path.join(out, "900-welcome.png") });

// 900 编辑器
await page.evaluate(() => window.__penna.newDocument());
await sleep(400);
await page.evaluate((content) => window.__penna.editor.setDocument({ type: "doc", content }), [
  { type: "paragraph", content: [{ type: "text", text: "1.6 标题：格式修订、段落标记、内置样式与分节" }] },
  { type: "paragraph", content: [{ type: "text", text: "引用段：这一段套用 Quote 内置段落样式，导出写入 w:pStyle。" }] },
  { type: "paragraph", content: [{ type: "text", text: "列表段：这一段套用 ListParagraph 样式，与引用段区分。" }] },
]);
await sleep(400);
await dismissGuard();
await page.screenshot({ path: path.join(out, "900-editor.png") });

console.log("shot-1.6 done");
await browser.disconnect();
