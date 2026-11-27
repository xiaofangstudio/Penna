import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const root = process.cwd();
const out = path.join(root, "review-0.6.0");
fs.mkdirSync(out, { recursive: true });
const cdp = process.env.PENNA_CDP || "http://127.0.0.1:9466";
const source = path.join(root, "review-0.2.0", "release", "M1-E2E.penna");
const packagePath = path.join(out, "M5-查找.penna");
const samplePath = path.join(out, "M5-样本.penna");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const copyTree = (src, dest) => {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) copyTree(from, to);
    else fs.copyFileSync(from, to);
  }
};

const browser = await puppeteer.connect({ browserURL: cdp, defaultViewport: null });
const page = (await browser.pages()).find((item) => item.url().includes("1422") || item.url().includes("tauri")) || (await browser.pages())[0];
const errors = [];
page.on("console", (message) => {
  if (message.type() === "error") errors.push(message.text());
});
page.on("pageerror", (error) => errors.push(String(error)));
await page.waitForFunction(() => Boolean(window.__penna), { timeout: 30000 });
await page.setViewport({ width: 1280, height: 820, deviceScaleFactor: 1 });

const text = () => page.evaluate(() => window.__penna.editor.getText());
const count = () =>
  page.$eval(".find-count", (element) => ({
    total: Number(element.dataset.total ?? 0),
    active: Number(element.dataset.active ?? 0),
    label: element.textContent ?? "",
  }));
const hits = (query, options = { ignoreWidth: true, wholeWord: false }) =>
  page.evaluate((value, opts) => window.__penna.search.hits(value, opts), query, options);
const openFind = async () => {
  if (await page.$(".find-panel")) return;
  await page.evaluate(() => {
    const button = [...document.querySelectorAll(".icon-btn")].find((item) => item.title.startsWith("查找替换"));
    if (button instanceof HTMLElement) button.click();
  });
  await page.waitForSelector(".find-panel", { timeout: 5000 });
  await sleep(200);
};
const setQuery = async (value) => {
  await page.click(".find-input");
  await page.keyboard.down("Control");
  await page.keyboard.press("a");
  await page.keyboard.up("Control");
  if (value) await page.type(".find-input", value, { delay: 15 });
  else await page.keyboard.press("Backspace");
  await sleep(260);
};
const setReplacement = async (value) => {
  await page.click(".find-replace-input");
  await page.keyboard.down("Control");
  await page.keyboard.press("a");
  await page.keyboard.up("Control");
  if (value) await page.type(".find-replace-input", value, { delay: 15 });
  else await page.keyboard.press("Backspace");
  await sleep(120);
};

copyTree(source, packagePath);
await page.evaluate(async (file) => await window.__penna.openPath(file), packagePath);
await sleep(700);

await page.evaluate(() =>
  window.__penna.editor.setText("Penna 全半角：Ｐｅｎｎａ penna。\nword sword word2 word.\n纸张 纸张 纸张"),
);
await sleep(350);
await page.click(".ProseMirror");
await sleep(150);

await page.keyboard.down("Control");
await page.keyboard.press("f");
await page.keyboard.up("Control");
await page.waitForSelector(".find-panel", { timeout: 5000 });
await sleep(220);
await setQuery("penna");
let state = await count();
if (state.total !== 3) throw new Error(`全半角查找应为 3 处，实际 ${state.total}`);
const hitList = await hits("penna");
if (hitList.length !== 3) throw new Error(`核心查找应为 3 处，实际 ${hitList.length}`);
const hitText = await page.evaluate(() => {
  const result = window.__penna.search.hits("penna", { ignoreWidth: true, wholeWord: false });
  const doc = window.__penna.editor.getText();
  return result.map((hit) => doc.slice(hit.from - 1, hit.to - 1));
});
if (JSON.stringify(hitText) !== JSON.stringify(["Penna", "Ｐｅｎｎａ", "penna"])) throw new Error(`命中位置偏移：${JSON.stringify(hitText)}`);
console.log("FIND WIDTH", JSON.stringify({ total: state.total, hits: hitText }));

await page.click("#find-width");
await sleep(250);
state = await count();
if (state.total !== 2) throw new Error(`关闭全半角后应为 2 处，实际 ${state.total}`);
console.log("FIND WIDTH OFF", state.total);
await page.click("#find-width");
await sleep(250);
state = await count();
if (state.total !== 3) throw new Error("重新开启全半角后数量未恢复");

await page.keyboard.press("Enter");
await sleep(220);
state = await count();
if (state.active !== 1 || state.label !== "第 1 / 3 处") throw new Error(`首个命中跳转失败：${JSON.stringify(state)}`);
if ((await page.$$(".search-hit-current")).length !== 1) throw new Error("首个命中没有当前高亮");
await page.keyboard.press("Enter");
await sleep(220);
state = await count();
if (state.active !== 2) throw new Error("Enter 未跳到第二个命中");
await page.keyboard.down("Shift");
await page.keyboard.press("Enter");
await page.keyboard.up("Shift");
await sleep(220);
state = await count();
if (state.active !== 1) throw new Error("Shift+Enter 未回到上一个命中");
console.log("JUMP", JSON.stringify(state));
await page.screenshot({ path: path.join(out, "950-find-active.png") });

await setReplacement("quill");
await page.click('button[title="替换当前"]');
await sleep(350);
let currentText = await text();
if (!currentText.startsWith("quill 全半角：Ｐｅｎｎａ penna。")) throw new Error(`当前替换结果异常：${currentText}`);
state = await count();
if (state.total !== 2) throw new Error(`替换后应剩 2 处，实际 ${state.total}`);
console.log("REPLACE ONE", JSON.stringify({ text: currentText.split("\n")[0], total: state.total }));

await page.click('button[title="全部替换"]');
await sleep(350);
currentText = await text();
if (currentText.toLowerCase().includes("penna")) throw new Error(`全部替换后仍残留 penna：${currentText}`);
const quillCount = (currentText.match(/quill/g) || []).length;
if (quillCount !== 3) throw new Error(`全部替换后应有 3 个 quill，实际 ${quillCount}`);
state = await count();
if (state.total !== 0 || state.label !== "未找到") throw new Error(`全部替换后计数异常：${JSON.stringify(state)}`);
const notice = await page.$eval(".find-notice", (element) => element.textContent ?? "");
if (!notice.includes("已替换 2 处")) throw new Error(`全部替换提示异常：${notice}`);
console.log("REPLACE ALL", JSON.stringify({ quillCount, notice }));

await page.evaluate(() => window.__penna.editor.setText("word sword word2 word."));
await sleep(300);
await setQuery("word");
console.log("WORD DEBUG", JSON.stringify({ query: await page.$eval(".find-input", (el) => el.value), text: await text(), state: await count() }));
state = await count();
if (state.total !== 4) throw new Error(`全字关闭应为 4 处，实际 ${state.total}`);
await page.click("#find-whole");
await sleep(250);
state = await count();
if (state.total !== 2) throw new Error(`全字匹配应为 2 处，实际 ${state.total}`);
const wholeHits = await hits("word", { ignoreWidth: true, wholeWord: true });
if (wholeHits.length !== 2) throw new Error("全字匹配核心结果不一致");
console.log("WHOLE", JSON.stringify({ off: 4, on: state.total }));
await setReplacement("W");
await page.click('button[title="全部替换"]');
await sleep(300);
currentText = await text();
if (currentText.trim() !== "W sword word2 W.") throw new Error(`全字替换结果异常：${JSON.stringify(currentText)}`);
console.log("WHOLE REPLACE", JSON.stringify(currentText));

await page.evaluate(async (file) => await window.__penna.saveTo(file), packagePath);
await sleep(300);
copyTree(source, samplePath);
await page.evaluate(async (file) => await window.__penna.openPath(file), samplePath);
await sleep(900);

await openFind();
await setQuery("纸张");
state = await count();
if (state.total < 3) throw new Error(`M1 样本里的“纸张”命中过少：${state.total}`);
await page.keyboard.press("Enter");
await page.keyboard.press("Enter");
await sleep(300);
await page.screenshot({ path: path.join(out, "950-find-active.png") });
state = await count();
console.log("REAL SAMPLE", JSON.stringify(state));

const crossHits = await hits("加粗、斜体");
if (crossHits.length !== 1) throw new Error(`跨样式命中应 1 处，实际 ${crossHits.length}：${JSON.stringify((await text()).match(/五、字符样式.{0,80}/)?.[0])}，斜体 ${JSON.stringify(await hits("斜体"))}`);
const crossText = await page.evaluate(() => {
  const result = window.__penna.search.hits("加粗、斜体", { ignoreWidth: true, wholeWord: false });
  const doc = window.__penna.editor.getText();
  return result.map((hit) => doc.slice(hit.from - 1, hit.to - 1));
});
if (crossText[0] !== "加粗、斜体") throw new Error(`跨样式命中文字异常：${crossText}`);
const tableHits = await hits("富文本");
if (tableHits.length < 2) throw new Error(`表格内查找命中过少：${tableHits.length}`);
console.log("MARKED & TABLE", JSON.stringify({ cross: crossText[0], tableHits: tableHits.length }));

await page.setViewport({ width: 900, height: 620, deviceScaleFactor: 1 });
await sleep(350);
const rect = await page.$eval(".find-panel", (element) => {
  const box = element.getBoundingClientRect();
  return { x: Math.round(box.x), y: Math.round(box.y), right: Math.round(box.right), bottom: Math.round(box.bottom), width: Math.round(box.width) };
});
if (rect.right > 900 || rect.x < 0 || rect.bottom > 620) throw new Error(`900 查找面板越界：${JSON.stringify(rect)}`);
await page.screenshot({ path: path.join(out, "951-find-900.png") });
console.log("PANEL900", JSON.stringify(rect));

await page.keyboard.press("Escape");
await sleep(300);
if (await page.$(".find-panel")) throw new Error("Esc 未关闭查找面板");
const leftovers = await page.$$eval(".search-hit", (nodes) => nodes.length);
if (leftovers !== 0) throw new Error(`关闭后仍残留高亮：${leftovers}`);
console.log("CLOSE", JSON.stringify({ panel: false, highlights: leftovers }));

if (errors.length) throw new Error(`控制台错误：${errors.join(" | ")}`);
console.log("ERRORS []");
console.log("M5 FIND REPLACE E2E OK");
await browser.disconnect();
