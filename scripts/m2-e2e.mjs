import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const root = process.cwd();
const out = process.env.PENNA_REVIEW_DIR || path.join(root, "review-0.3.0", "release");
const packagePath = path.join(out, "M2-E2E.docx");
const cdp = process.env.PENNA_CDP || "http://127.0.0.1:9462";
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const browser = await puppeteer.connect({ browserURL: cdp, defaultViewport: null });
const pages = await browser.pages();
const page = pages.find((item) => item.url().includes("1422") || item.url().includes("1424")) || pages[0];
const errors = [];
page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
page.on("pageerror", (error) => errors.push(String(error)));
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForFunction(() => Boolean(window.__penna), { timeout: 30000 });
await page.setViewport({ width: 1280, height: 820, deviceScaleFactor: 1 });
await page.evaluate(() => window.__penna.newDocument());
await sleep(500);

const content = [{ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Papyra 办公套件" }] }];
for (let section = 1; section <= 5; section += 1) {
  content.push({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: `第 ${section} 章 · 页面与目录` }] });
  for (let index = 0; index < 6; index += 1) {
    content.push({ type: "paragraph", content: [{ type: "text", text: `这是第 ${section} 章的第 ${index + 1} 段正文，用来把页面撑到多页，验证页码、页眉页脚、目录跳转与纸张尺寸随设置变化。` }] });
  }
}
await page.evaluate((doc) => window.__penna.editor.setDocument({ type: "doc", content: doc }), content);
await sleep(700);
await page.evaluate(() => window.__penna.editor.insertToc());
await sleep(2450);
await page.evaluate((file) => window.__penna.saveTo(file), packagePath);
await sleep(600);

async function layoutInfo() {
  return page.evaluate(() => {
    const card = document.querySelector(".page-card");
    const rect = card.getBoundingClientRect();
    const stride = rect.height + 36;
    const toc = [...document.querySelectorAll(".doc-toc-page")].map((item) => Number(item.textContent));
    const headings = [...document.querySelectorAll(".penna-prose h1, .penna-prose h2")].map((item) =>
      Math.floor((item.getBoundingClientRect().top - rect.top + 2) / stride) + 1,
    );
    return { page: window.__penna.page(), toc, headings, cards: document.querySelectorAll(".page-card").length, width: Math.round(rect.width), height: Math.round(rect.height) };
  });
}

const initial = await layoutInfo();
console.log("INITIAL", JSON.stringify(initial));
if (JSON.stringify(initial.toc) !== JSON.stringify(initial.headings)) throw new Error("initial TOC mismatch");

async function openPagePanel() {
  if (await page.evaluate(() => Boolean(document.querySelector(".page-panel")))) return;
  await page.evaluate(() => {
    const tab = [...document.querySelectorAll(".doc-tabs button")].find((item) => item.textContent?.trim() === "布局");
    if (tab instanceof HTMLElement) tab.click();
  });
  await sleep(200);
  await page.evaluate(() => {
    const button = [...document.querySelectorAll(".rb-large")].find((item) => item.title === "页面设置");
    if (button instanceof HTMLElement) button.click();
  });
  await sleep(350);
}

await openPagePanel();
const panel = await page.evaluate(() => {
  const element = document.querySelector(".page-panel");
  const rect = element.getBoundingClientRect();
  return { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height), scroll: element.scrollHeight, client: element.clientHeight };
});
await page.mouse.move(640, 40);
await page.screenshot({ path: path.join(out, "910-page-panel.png") });console.log("PANEL1280", JSON.stringify(panel));

await page.evaluate(() => {
  const select = document.querySelector(".paper-row select");
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
  setter.call(select, "A5");
  select.dispatchEvent(new Event("change", { bubbles: true }));
});
await sleep(200);
await page.evaluate(() => {
  const button = [...document.querySelectorAll(".orientation-toggle button")].find((item) => item.textContent === "横");
  if (button instanceof HTMLElement) button.click();
});
await sleep(200);
await page.evaluate(() => {
  const inputs = [...document.querySelectorAll(".margin-grid input")];
  const values = ["18", "18", "20", "20"];
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  inputs.forEach((element, index) => {
    setter.call(element, values[index]);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
});
await sleep(200);
await page.evaluate(() => {
  const input = document.querySelectorAll(".text-line input")[0];
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  setter.call(input, "Papyra · 内部稿");
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
await sleep(150);
await page.evaluate(() => {
  const button = [...document.querySelectorAll(".align-toggle button")].find((item) => item.textContent === "右");
  if (button instanceof HTMLElement) button.click();
});
await sleep(150);
await page.evaluate(() => document.querySelector(".page-primary").click());
await sleep(1800);
const applied = await layoutInfo();
console.log("APPLIED", JSON.stringify(applied));
await page.evaluate((file) => window.__penna.saveTo(file), packagePath);
await sleep(800);
await page.mouse.move(20, 800);
await sleep(150);
await page.screenshot({ path: path.join(out, "911-page-a5.png") });
if (applied.page.paper !== "A5" || applied.page.showRuler !== true || applied.page.pageNumberAlign !== "right" || applied.cards < 5) throw new Error("page settings mismatch");
if (JSON.stringify(applied.toc) !== JSON.stringify(applied.headings)) throw new Error("TOC after page change mismatch");

const point = await page.evaluate(() => {
  const row = [...document.querySelectorAll(".doc-toc-row")].find((item) => item.textContent.includes("第 4 章"));
  const rect = row.getBoundingClientRect();
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
});
await page.mouse.click(point.x, point.y);
await sleep(900);
const jumped = await page.evaluate(() => ({ scrollTop: Math.round(document.querySelector(".paper-scroll").scrollTop), footer: document.querySelector(".page-footer")?.textContent }));
console.log("JUMP", JSON.stringify(jumped));
await page.screenshot({ path: path.join(out, "912-toc-jump.png") });
if (jumped.scrollTop < 500) throw new Error("TOC jump did not scroll");

await page.evaluate(() => { document.querySelector(".paper-scroll").scrollTop = 0; });
await sleep(400);
await page.evaluate((file) => window.__penna.openPath(file), packagePath);
await sleep(1400);
const reopened = await layoutInfo();
console.log("REOPEN", JSON.stringify(reopened));
await page.screenshot({ path: path.join(out, "913-page-reopen.png") });
if (reopened.page.paper !== "A5" || reopened.page.widthMm !== 210 || reopened.page.header !== "Papyra · 内部稿") throw new Error("page settings did not persist");
if (JSON.stringify(reopened.toc) !== JSON.stringify(reopened.headings)) throw new Error("TOC after reopen mismatch");

await page.setViewport({ width: 900, height: 620, deviceScaleFactor: 1 });
await sleep(500);
await openPagePanel();
const compact = await page.evaluate(() => {
  const element = document.querySelector(".page-panel");
  const rect = element.getBoundingClientRect();
  return { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height), scroll: element.scrollHeight, client: element.clientHeight };
});
await page.screenshot({ path: path.join(out, "914-page-900.png") });
console.log("PANEL900", JSON.stringify(compact));
if (compact.x + compact.w > 900 || compact.y + compact.h > 620 || compact.scroll > compact.client) throw new Error("900 page panel overflow");
await page.setViewport({ width: 1280, height: 820, deviceScaleFactor: 1 });

console.log("ERRORS", JSON.stringify(errors.slice(0, 10)));
if (errors.length) throw new Error("console errors during M2 e2e");
console.log("M2 PAGE E2E OK");
await browser.disconnect();
