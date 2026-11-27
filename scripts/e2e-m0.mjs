import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = process.env.PENNA_REVIEW_DIR || path.join(root, "review-m0");
const cdp = process.env.PENNA_CDP || "9446";
const savePath = path.join(out, "M0-E2E.penna").replaceAll("\\", "/");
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
await page.waitForSelector('[data-phase="splash"]', { timeout: 8000 });
await sleep(180);
await page.screenshot({ path: path.join(out, "000-splash.png") });
await page.waitForSelector('[data-phase="welcome"]', { timeout: 10000 });
await sleep(400);
await page.screenshot({ path: path.join(out, "001-welcome.png") });

const welcome = await page.evaluate(() => ({
  overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
  heading: document.querySelector(".welcome-hero h1")?.textContent?.replace(/\s+/g, ""),
  buttons: [...document.querySelectorAll(".welcome-hero button")].map((node) => node.textContent?.trim()),
  recent: document.querySelector(".recent-head h2")?.textContent,
  paper: document.querySelector(".recent-empty") ? "empty" : "recent",
}));
assert.equal(welcome.overflow, false, "欢迎页出现横向溢出");
assert.equal(welcome.heading, "把字写好，把页排齐。");
assert.ok(welcome.buttons.some((value) => value?.includes("新建文档")), "缺少新建入口");
assert.ok(welcome.buttons.some((value) => value?.includes("打开 .penna")), "缺少打开入口");
log("WELCOME OK · 新建 / 打开 / 最近文档 / 无横向溢出");

await page.click(".welcome-hero .btn-primary");
await page.waitForSelector('[data-phase="editor"]', { timeout: 10000 });
await sleep(450);
await page.screenshot({ path: path.join(out, "002-new-document.png") });

const blank = await page.evaluate(() => ({
  pages: document.querySelectorAll(".page-card").length,
  card: (() => {
    const node = document.querySelector(".page-card");
    const rect = node?.getBoundingClientRect();
    return rect ? { width: Math.round(rect.width), height: Math.round(rect.height) } : null;
  })(),
  placeholder: document.querySelector(".penna-prose p.is-editor-empty")?.getAttribute("data-placeholder"),
  status: document.querySelector(".status-center")?.textContent,
  state: document.querySelector(".doc-state")?.textContent,
}));
assert.equal(blank.pages, 1, `空白文档页数异常 ${blank.pages}`);
assert.deepEqual(blank.card, { width: 794, height: 1123 });
assert.equal(blank.placeholder, "从这里开始写……");
assert.equal(blank.status, "第 1 页 / 共 1 页");
assert.equal(blank.state, "尚未保存");
log("NEW DOC OK · A4 794×1123 · 1 页 · 占位提示 · 尚未保存");

await page.evaluate(() => {
  const body = "纸张分页必须经过真实测量：标题、段落、页眉页脚各自落位，正文不能挤进页脚。";
  const content = [
    { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "写给对方的第一页" }] },
    { type: "paragraph", content: [{ type: "text", text: "这是一份用来检查标题、段落和纸张分页的样张。正文从第二行开始留有首行缩进，页眉在版心上方，页脚承载页码。" }] },
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "一、纸面与版心" }] },
    { type: "paragraph", content: [{ type: "text", text: "页面按 A4 排版，版心宽度与页边距都由 page.json 控制；页眉、页脚与正文互不重叠。" }] },
  ];
  for (let index = 0; index < 70; index += 1) {
    content.push({
      type: "paragraph",
      content: [{ type: "text", text: `第 ${index + 1} 段。${body.repeat(2)}` }],
    });
  }
  window.__penna.editor.setDocument({ type: "doc", content });
});
await sleep(1400);
await page.evaluate(() => {
  const scroll = document.querySelector(".paper-scroll");
  if (scroll) scroll.scrollTop = 0;
});
await sleep(200);
await page.screenshot({ path: path.join(out, "003-paginated.png") });

const paginated = await page.evaluate(() => {
  const cards = [...document.querySelectorAll(".page-card")];
  const footer = document.querySelector(".page-footer")?.textContent?.trim();
  const gaps = [...document.querySelectorAll(".page-gap")];
  const firstContent = document.querySelector(".penna-prose h1")?.getBoundingClientRect();
  const firstCard = cards[0]?.getBoundingClientRect();
  return {
    pages: cards.length,
    gaps: gaps.length,
    footer,
    footerCount: document.querySelectorAll(".page-footer").length,
    headerCount: document.querySelectorAll(".page-header").length,
    contentOffset: firstContent && firstCard ? Math.round(firstContent.top - firstCard.top) : null,
    cardTops: cards.slice(0, 3).map((node) => Math.round(node.getBoundingClientRect().top)),
    words: document.querySelector(".word-chip")?.textContent,
    state: document.querySelector(".doc-state")?.textContent,
    canvasHeight: document.querySelector(".paper-canvas")?.getBoundingClientRect().height,
    scrollHeight: document.querySelector(".paper-scroll")?.scrollHeight,
  };
});
assert.ok(paginated.pages >= 4, `自动分页未生效：${paginated.pages}`);
assert.equal(paginated.gaps, paginated.pages - 1);
assert.equal(paginated.footerCount, paginated.pages);
assert.equal(paginated.headerCount, paginated.pages);
assert.ok((paginated.contentOffset ?? 999) >= 72 && (paginated.contentOffset ?? 0) <= 84, `首行未落在版心：${paginated.contentOffset}`);
assert.ok(paginated.footer?.startsWith(`第 1 页 / 共 ${paginated.pages} 页`), `页脚页码错误：${paginated.footer}`);
assert.ok(paginated.words && !paginated.words.startsWith("0 "), `字数未更新：${paginated.words}`);
assert.equal(paginated.state, "未保存");
log(`PAGINATION OK · ${paginated.pages} 页 · ${paginated.gaps} 个分页 · 页眉页脚逐页 · 版心偏移 ${paginated.contentOffset}px · ${paginated.words}`);

await page.evaluate(() => {
  const scroll = document.querySelector(".paper-scroll");
  if (scroll) scroll.scrollTop = 1040;
});
await sleep(400);
await page.screenshot({ path: path.join(out, "004-page-boundary.png") });
const boundary = await page.evaluate(() => ({
  status: document.querySelector(".status-center")?.textContent,
  page2Header: [...document.querySelectorAll(".page-header")][1]?.textContent,
}));
assert.ok(boundary.status?.includes("第 2 页"), `滚动后当前页未更新：${boundary.status}`);
assert.ok(boundary.page2Header?.includes("未命名文档"));
log(`PAGE BOUNDARY OK · ${boundary.status}`);

await page.click(".penna-prose h2");
await page.click(".style-trigger");
await sleep(250);
const style = await page.evaluate(() => ({
  items: document.querySelectorAll(".style-item").length,
  builtin: document.querySelectorAll(".style-item:not(.custom-style-item)").length,
  custom: [...document.querySelectorAll(".custom-style-item .style-preview")].map((item) => item.textContent),
  active: document.querySelector(".style-item.active .style-preview")?.textContent,
  label: document.querySelector(".style-trigger span")?.textContent,
}));
assert.equal(style.items, 12);
assert.equal(style.builtin, 9);
assert.deepEqual(style.custom, ["摘要", "引文", "小标题"]);
assert.equal(style.active, "标题 2");
assert.equal(style.label, "标题 2");
await page.screenshot({ path: path.join(out, "005-style-menu.png") });
await page.keyboard.press("Escape");
log("STYLE OK · 正文 / H1–H6 / 引用 / 代码块 · 光标在标题 2 时状态同步");

const saved = await page.evaluate((target) => window.__penna.saveTo(target), savePath);
assert.equal(saved, true);
await sleep(400);
const packageInfo = await page.evaluate(() => window.__penna.state());
assert.equal(packageInfo.dirty, false);
assert.equal(packageInfo.title, "M0-E2E");
assert.equal(packageInfo.saveState, "saved");
for (const file of ["document.json", "page.json", "comments.json"]) {
  assert.ok(fs.existsSync(path.join(savePath, file)), `缺少 ${file}`);
}
assert.ok(fs.existsSync(path.join(savePath, "media")), "缺少 media 目录");
assert.ok(fs.existsSync(path.join(savePath, "snapshots")), "缺少 snapshots 目录");
const docBytes = fs.statSync(path.join(savePath, "document.json")).size;
assert.ok(docBytes > 3000, `document.json 过小：${docBytes}`);
log(`SAVE OK · .penna 目录包 · document.json ${docBytes} B · page.json / comments / media / snapshots`);

await page.evaluate(() => window.__penna.back());
await page.waitForSelector('[data-phase="welcome"]', { timeout: 8000 });
await sleep(400);
await page.screenshot({ path: path.join(out, "006-recent.png") });
const recent = await page.evaluate(() => ({
  cards: document.querySelectorAll(".recent-card").length,
  first: document.querySelector(".recent-card .recent-meta strong")?.textContent,
  words: document.querySelector(".recent-card .recent-meta span")?.textContent,
}));
assert.equal(recent.cards, 1, `最近文档数量异常 ${recent.cards}`);
assert.equal(recent.first, "M0-E2E");
assert.ok(recent.words?.includes("字"));
log(`RECENT OK · ${recent.first} · ${recent.words}`);

await page.evaluate((target) => window.__penna.openPath(target), savePath);
await page.waitForSelector('[data-phase="editor"]', { timeout: 8000 });
await page.waitForFunction(() => document.querySelectorAll(".page-card").length >= 4, { timeout: 10000 });
await sleep(800);
await page.screenshot({ path: path.join(out, "007-reopen.png") });
const reopened = await page.evaluate(() => ({
  title: document.querySelector(".doc-title strong")?.textContent,
  state: document.querySelector(".doc-state")?.textContent,
  pages: document.querySelectorAll(".page-card").length,
  text: window.__penna.editor.getText?.().slice(0, 30),
  status: document.querySelector(".status-center")?.textContent,
  words: document.querySelector(".word-chip")?.textContent,
}));
assert.equal(reopened.title, "M0-E2E");
assert.equal(reopened.state, "已保存");
assert.ok(reopened.pages >= 4);
assert.ok(reopened.text?.startsWith("写给对方的第一页"));
assert.ok(reopened.status?.includes(`/ 共 ${reopened.pages} 页`));
assert.ok(reopened.words && !reopened.words.startsWith("0 "));
log(`REOPEN OK · ${reopened.title} · ${reopened.pages} 页 · ${reopened.status} · ${reopened.words}`);

await page.setViewport({ width: 900, height: 620, deviceScaleFactor: 1.5 });
await sleep(700);
await page.evaluate(() => {
  const scroll = document.querySelector(".paper-scroll");
  if (scroll) scroll.scrollTop = 0;
});
await sleep(200);
await page.screenshot({ path: path.join(out, "008-editor-900.png") });
const narrow = await page.evaluate(() => ({
  overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
  bar: (() => {
    const node = document.querySelector(".doc-bar");
    return node ? { scroll: node.scrollWidth, client: node.clientWidth } : null;
  })(),
  tools: (() => {
    const node = document.querySelector(".doc-tools")?.getBoundingClientRect();
    return node ? { left: Math.round(node.left), right: Math.round(node.right) } : null;
  })(),
  pageWidth: Math.round(document.querySelector(".page-card")?.getBoundingClientRect().width ?? 0),
  status: document.querySelector(".status-center")?.textContent,
}));
assert.equal(narrow.overflow, false, "900 窗口横向溢出");
assert.equal(narrow.bar?.scroll, narrow.bar?.client);
assert.ok(narrow.tools && narrow.tools.left >= 0 && narrow.tools.right <= 900, `工具条越界 ${JSON.stringify(narrow.tools)}`);
assert.equal(narrow.pageWidth, 794);
log(`LAYOUT 900 OK · 工具条 ${narrow.tools?.left}–${narrow.tools?.right} · 纸张 794 · 无溢出`);

const marker = "自动保存验证";
await page.evaluate(() => window.__penna.editor.focus("end"));
await page.keyboard.type(marker, { delay: 16 });
await sleep(2400);
const autosaveFile = fs.readFileSync(path.join(savePath, "document.json"), "utf8");
assert.ok(autosaveFile.includes(marker), "1.4 秒防抖自动保存未落盘");
const autosaveState = await page.evaluate(() => ({
  dirty: window.__penna.state().dirty,
  state: document.querySelector(".doc-state")?.textContent,
  saveState: document.querySelector(".status-save")?.textContent,
}));
assert.equal(autosaveState.dirty, false);
assert.equal(autosaveState.state, "已保存");
assert.ok(autosaveState.saveState?.includes("已写入 .penna"));
log("AUTOSAVE OK · 输入后自动落盘 · 状态回到已保存");

await page.keyboard.down("Control");
for (let index = 0; index < 8; index += 1) {
  await page.keyboard.press("KeyZ");
  await sleep(60);
}
await page.keyboard.up("Control");
await sleep(2200);
const revertedFile = fs.readFileSync(path.join(savePath, "document.json"), "utf8");
assert.ok(!revertedFile.includes(marker), "撤销后自动保存未回写");
log("AUTOSAVE UNDO OK · 撤销后再次落盘");

await page.evaluate(() => window.__penna.back());
await page.waitForSelector('[data-phase="welcome"]', { timeout: 8000 });
await sleep(400);
await page.screenshot({ path: path.join(out, "009-welcome-900.png") });
const welcomeNarrow = await page.evaluate(() => ({
  overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
  panel: document.querySelector(".recent-panel")?.getBoundingClientRect().toJSON(),
}));
assert.equal(welcomeNarrow.overflow, false, "900 欢迎页横向溢出");
assert.ok((welcomeNarrow.panel?.right ?? 999) <= 900);
log("WELCOME 900 OK · 左栏 262 / 面板不越界");

await page.setViewport({ width: 1280, height: 820, deviceScaleFactor: 1.5 });
await sleep(300);
await page.evaluate(() => window.__penna.newDocument());
await page.waitForSelector('[data-phase="editor"]', { timeout: 8000 });
await sleep(300);
await page.evaluate(() => window.__penna.editor.focus());
await page.keyboard.type("这句话还没有写入磁盘。", { delay: 20 });
await sleep(300);
await page.evaluate(() => window.__penna.back());
await page.waitForSelector(".leave-modal", { timeout: 5000 });
await sleep(250);
await page.screenshot({ path: path.join(out, "010-leave-modal.png") });
const leave = await page.evaluate(() => ({
  title: document.querySelector(".leave-modal h2")?.textContent,
  buttons: [...document.querySelectorAll(".leave-actions button")].map((node) => node.textContent?.trim()),
  modal: (() => {
    const node = document.querySelector(".leave-modal")?.getBoundingClientRect();
    return node ? { width: Math.round(node.width), left: Math.round(node.left), right: Math.round(node.right) } : null;
  })(),
  scrim: Boolean(document.querySelector(".modal-scrim")),
}));
assert.equal(leave.scrim, true);
assert.equal(leave.title, "这份文档还没保存");
assert.deepEqual(leave.buttons, ["继续编辑", "不保存", "保存并继续"]);
assert.ok(leave.modal && leave.modal.width <= 460 && leave.modal.left >= 0 && leave.modal.right <= 1280);
await page.click(".leave-actions .btn-quiet.danger");
await page.waitForSelector('[data-phase="welcome"]', { timeout: 5000 });
log(`LEAVE GUARD OK · ${leave.title} · 三选项 · 不保存回到欢迎页`);

assert.deepEqual(errors, [], `控制台错误：${errors.join(" | ")}`);
fs.writeFileSync(path.join(out, process.env.PENNA_E2E_LOG || "m0-e2e.txt"), `${lines.join("\n")}\n`, "utf8");
await browser.disconnect();
console.log("\nALL PENNA M0 CHECKS PASSED");

