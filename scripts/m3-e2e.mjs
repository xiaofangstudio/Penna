import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const root = process.cwd();
const out = process.env.PENNA_REVIEW_DIR || path.join(root, "review-0.4.0");
const cdp = process.env.PENNA_CDP || "http://127.0.0.1:9449";
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const source = process.env.PENNA_SOURCE || path.join(root, "review-0.2.0", "release", "M1-E2E.penna");
const exported = path.join(out, "M3-M1-export.docx");
const degraded = process.env.PENNA_DEGRADE || path.join(root, "review-0.4.0", "M3-降级样本.docx");
const packagePath = path.join(out, "M3-导入.penna");

const browser = await puppeteer.connect({ browserURL: cdp, defaultViewport: null });
const pages = await browser.pages();
const page = pages.find((item) => item.url().includes("1422")) || pages[0];
const errors = [];
page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
page.on("pageerror", (error) => errors.push(String(error)));
await page.waitForFunction(() => Boolean(window.__penna), { timeout: 30000 });
await page.setViewport({ width: 1280, height: 820, deviceScaleFactor: 1 });

async function dismiss() {
  await page.evaluate(() => window.__penna.dismissDocxNotice());
  await sleep(150);
}

await page.evaluate(async (file) => await window.__penna.openPath(file), source);
await sleep(1200);
await page.waitForFunction(() => window.__penna.editor.pages() >= 3, { timeout: 30000 });

await page.evaluate(() => {
  const button = [...document.querySelectorAll(".icon-btn")].find((item) => item.title === "导出 / 打印");
  if (button instanceof HTMLElement) button.click();
});
await page.waitForSelector(".docx-menu", { timeout: 5000 });
await sleep(200);
await page.screenshot({ path: path.join(out, "930-docx-menu.png") });
await page.keyboard.press("Escape");
await page.waitForFunction(() => !document.querySelector(".docx-menu"), { timeout: 3000 });

const exportedOk = await page.evaluate(async (file) => await window.__penna.exportDocx(file), exported);
if (!exportedOk) throw new Error("导出 docx 失败");
await sleep(500);
const exportNotice = await page.evaluate(() => window.__penna.docxNotice());
console.log("EXPORT NOTICE", JSON.stringify(exportNotice));
await page.screenshot({ path: path.join(out, "931-docx-export-warning.png") });
await dismiss();

const importedOk = await page.evaluate(async (file) => await window.__penna.importDocx(file), exported);
if (!importedOk) throw new Error("导入 docx 失败");
await sleep(1200);
await page.waitForFunction(() => window.__penna.state().title === "M3-M1-export", { timeout: 30000 });
const imported = await page.evaluate(() => {
  const json = window.__penna.editor.getJSON();
  const counts = {};
  const walk = (node) => {
    counts[node.type] = (counts[node.type] || 0) + 1;
    (node.content || []).forEach(walk);
  };
  walk(json);
  return {
    state: window.__penna.state(),
    pages: window.__penna.editor.pages(),
    counts,
    text: window.__penna.editor.getText(),
    page: window.__penna.page(),
    notice: window.__penna.docxNotice(),
  };
});
console.log("IMPORTED", JSON.stringify({ state: imported.state, pages: imported.pages, counts: imported.counts, page: imported.page, notice: imported.notice }));
if (imported.state.path !== null || !imported.state.dirty) throw new Error("导入后文档状态不正确");
if (!imported.counts.table || !imported.counts.image || !imported.counts.heading) throw new Error("段落 / 表格 / 图片未保留");
if (imported.notice) throw new Error("正常 docx 不应出现降级提示");
await page.screenshot({ path: path.join(out, "932-docx-imported.png") });

const degradedOk = await page.evaluate(async (file) => await window.__penna.importDocx(file), degraded);
if (!degradedOk) throw new Error("降级样本导入失败");
await sleep(900);
const notice = await page.evaluate(() => window.__penna.docxNotice());
console.log("DEGRADE NOTICE", JSON.stringify(notice));
if (!notice || !notice.items.some((item) => item.kind.includes("SmartArt")) || !notice.items.some((item) => item.kind.includes("文本框"))) {
  throw new Error("降级清单缺少 SmartArt / 文本框");
}
await page.screenshot({ path: path.join(out, "933-docx-degrade.png") });
await dismiss();

const savedText = await page.evaluate(() => window.__penna.editor.getText());
const saved = await page.evaluate(async (file) => await window.__penna.saveTo(file), packagePath);
if (!saved) throw new Error("导入文档保存 .penna 失败");
await sleep(900);
console.log("SAVED", JSON.stringify(await page.evaluate(() => window.__penna.state())));
await page.screenshot({ path: path.join(out, "934-docx-saved.png") });

await page.evaluate(async (file) => await window.__penna.openPath(file), packagePath);
await sleep(1200);
await page.waitForFunction(() => window.__penna.editor.pages() >= 1, { timeout: 30000 });
const reopened = await page.evaluate(() => ({
  state: window.__penna.state(),
  pages: window.__penna.editor.pages(),
  text: window.__penna.editor.getText(),
}));
console.log("REOPEN", JSON.stringify({ title: reopened.state.title, pages: reopened.pages, chars: reopened.text.length, textSame: reopened.text === savedText }));
if (reopened.text !== savedText) throw new Error(".penna 重开后导入内容不一致");
if (reopened.state.title !== "M3-导入") throw new Error(".penna 重开标题不正确");

await page.setViewport({ width: 900, height: 620, deviceScaleFactor: 1 });
await sleep(300);
await page.evaluate(() => {
  const button = [...document.querySelectorAll(".icon-btn")].find((item) => item.title === "导出 / 打印");
  if (button instanceof HTMLElement) button.click();
});
await page.waitForSelector(".docx-menu", { timeout: 5000 });
await sleep(200);
const menu = await page.evaluate(() => {
  const element = document.querySelector(".docx-menu");
  const rect = element.getBoundingClientRect();
  return { x: Math.round(rect.x), y: Math.round(rect.y), right: Math.round(rect.right), bottom: Math.round(rect.bottom), width: Math.round(rect.width) };
});
console.log("MENU900", JSON.stringify(menu));
await page.screenshot({ path: path.join(out, "935-docx-900.png") });
if (menu.x < 0 || menu.y < 0 || menu.right > 900 || menu.bottom > 620) throw new Error("900 下 docx 菜单越界");

console.log("ERRORS", JSON.stringify(errors.filter((text) => !text.includes("Failed to load resource"))));
if (errors.some((text) => !text.includes("Failed to load resource"))) throw new Error("控制台错误");
console.log("M3 DOCX E2E OK");
await browser.disconnect();
