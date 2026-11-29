import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import puppeteer from "puppeteer-core";

const root = process.cwd();
const out = process.env.PENNA_REVIEW_DIR || path.join(root, "review-0.9.0");
const cdp = process.env.PENNA_CDP || "9462";
const txtPath = path.join(out, "M8-纯文本.txt");
const docxPath = path.join(out, "M8-标准文档.docx");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

fs.mkdirSync(out, { recursive: true });
const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${cdp}`, defaultViewport: null });
const pages = await browser.pages();
const page = pages.find((item) => item.url().includes("1422") || item.url().includes("tauri")) || pages[0];
if (!page) throw new Error("找不到 Penna 窗口页面");

const errors = [];
page.on("console", (message) => {
  if (message.type() === "error") errors.push(message.text());
});
page.on("pageerror", (error) => errors.push(error.stack || String(error)));
const lines = [];
const log = (line) => {
  lines.push(line);
  console.log(line);
};

await page.setViewport({ width: 1280, height: 820, deviceScaleFactor: 1.5 });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForSelector('[data-phase="welcome"]', { timeout: 12000 });
await sleep(500);
await page.screenshot({ path: path.join(out, "020-welcome-format.png") });
const welcome = await page.evaluate(() => ({
  hero: document.querySelector(".welcome-hero")?.innerText,
  foot: document.querySelector(".recent-foot")?.innerText,
  overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
}));
assert.ok(welcome.hero?.includes("打开文档"));
assert.ok(welcome.hero?.includes("docx / txt"));
assert.ok(welcome.foot?.includes(".docx / .txt"));
assert.equal(welcome.overflow, false);
log("WELCOME FORMAT OK · 打开文档 / docx / txt / 无横向溢出");

await page.click(".welcome-hero .btn-primary");
await page.waitForSelector('[data-phase="editor"]', { timeout: 10000 });
await sleep(400);
await page.evaluate(() => window.__penna.editor.setText("第一行纯文本\n\n第三行纯文本"));
await page.click(".ProseMirror");
await sleep(200);
const savedTxt = await page.evaluate((target) => window.__penna.saveTo(target), txtPath);
assert.equal(savedTxt, true);
await sleep(300);
assert.ok(fs.existsSync(txtPath), "缺少 .txt 文件");
const rawTxt = fs.readFileSync(txtPath, "utf8");
assert.equal(rawTxt, "第一行纯文本\r\n\r\n第三行纯文本");
assert.equal(fs.readFileSync(txtPath).length, Buffer.byteLength(rawTxt));
log(`TXT SAVE OK · ${fs.statSync(txtPath).size} B · 两段之间保留空行`);

await page.evaluate(() => window.__penna.back());
await page.waitForSelector('[data-phase="welcome"]', { timeout: 8000 });
await page.evaluate((target) => window.__penna.openPath(target), txtPath);
await page.waitForSelector('[data-phase="editor"]', { timeout: 8000 });
await sleep(700);
const txtOpen = await page.evaluate(() => ({
  title: document.querySelector(".doc-title strong")?.textContent,
  paragraphs: window.__penna.editor.getJSON().content.map((node) => node.content?.map((child) => child.text).join("") ?? ""),
  pages: document.querySelectorAll(".page-card").length,
  state: document.querySelector(".doc-state")?.textContent,
}));
assert.equal(txtOpen.title, "M8-纯文本");
assert.deepEqual(txtOpen.paragraphs, ["第一行纯文本", "", "第三行纯文本"]);
assert.equal(txtOpen.pages, 1);
assert.equal(txtOpen.state, "已保存");
await page.screenshot({ path: path.join(out, "021-txt-open.png") });
log(`TXT OPEN OK · ${txtOpen.title} · 1 页 · 文本逐字一致`);

const savedDocx = await page.evaluate((target) => window.__penna.saveTo(target), docxPath);
assert.equal(savedDocx, true);
await sleep(300);
assert.ok(fs.existsSync(docxPath), "缺少 .docx 文件");
const entries = execFileSync("tar", ["-tf", docxPath], { encoding: "utf8" })
  .split(/\r?\n/)
  .filter(Boolean);
for (const name of ["word/document.xml", "word/styles.xml", "word/penna.xml"]) {
  assert.ok(entries.includes(name), `docx 缺少 ${name}`);
}
assert.ok(!entries.some((name) => /\.penna$/i.test(name)), "docx 内混入私有后缀");
log(`DOCX STRUCTURE OK · ${fs.statSync(docxPath).size} B · Word 正文 + Penna 原生部件`);

await page.evaluate(() => window.__penna.back());
await page.waitForSelector('[data-phase="welcome"]', { timeout: 8000 });
await page.evaluate((target) => window.__penna.openPath(target), docxPath);
await page.waitForSelector('[data-phase="editor"]', { timeout: 8000 });
await sleep(700);
const docxOpen = await page.evaluate(() => ({
  title: document.querySelector(".doc-title strong")?.textContent,
  paragraphs: window.__penna.editor.getJSON().content.map((node) => node.content?.map((child) => child.text).join("") ?? ""),
  state: document.querySelector(".doc-state")?.textContent,
}));
assert.equal(docxOpen.title, "M8-标准文档");
assert.deepEqual(docxOpen.paragraphs, ["第一行纯文本", "", "第三行纯文本"]);
assert.equal(docxOpen.state, "已保存");
await page.screenshot({ path: path.join(out, "022-docx-reopen.png") });
log(`DOCX REOPEN OK · ${docxOpen.title} · 文本逐字一致`);

assert.deepEqual(errors, []);
log("FORMAT E2E OK · 控制台 0 错误");
fs.writeFileSync(path.join(out, process.env.PENNA_E2E_LOG || "format-e2e.txt"), `${lines.join("\n")}\n`, "utf8");
await browser.disconnect();
