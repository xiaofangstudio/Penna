import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const root = process.cwd();
const out = process.env.PENNA_REVIEW_DIR || path.join(root, "review-0.5.0");
const cdp = process.env.PENNA_CDP || "http://127.0.0.1:9462";
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const source = path.join(root, "review-0.2.0", "release", "M1-E2E.penna");
const packagePath = path.join(out, "M4-批注.docx");
const htmlPath = path.join(out, "M4-导出.html");
const pdfPath = path.join(out, "M4-导出.pdf");
const markdownPath = path.join(out, "M4-导出.md");

const browser = await puppeteer.connect({ browserURL: cdp, defaultViewport: null });
const pages = await browser.pages();
const page = pages.find((item) => item.url().includes("1422") || item.url().includes("tauri")) || pages[0];
const errors = [];
page.on("console", (message) => {
  if (message.type() === "error") errors.push(message.text());
});
page.on("pageerror", (error) => errors.push(String(error)));
await page.waitForFunction(() => Boolean(window.__penna), { timeout: 30000 });
await page.setViewport({ width: 1280, height: 820, deviceScaleFactor: 1 });

await page.evaluate(async (file) => await window.__penna.openPath(file), source);
await sleep(1200);
await page.waitForFunction(() => window.__penna.editor.pages() >= 3, { timeout: 30000 });
const copied = await page.evaluate(async (file) => await window.__penna.saveTo(file), packagePath);
if (!copied) throw new Error("准备批注样本失败");
await sleep(300);

const openPanel = async () => {
  if (await page.$(".comment-panel")) return;
  await page.evaluate(() => {
    const tab = [...document.querySelectorAll(".doc-tabs button")].find((item) => item.textContent?.trim() === "审阅");
    if (tab instanceof HTMLElement) tab.click();
  });
  await sleep(150);
  await page.evaluate(() => {
    const button = [...document.querySelectorAll(".rb-large")].find((item) => item.title === "批注面板" || item.title === "批注");
    if (button instanceof HTMLElement) button.click();
  });
  await page.waitForSelector(".comment-panel", { timeout: 5000 });
  await sleep(220);
};

await openPanel();
await page.evaluate(() => window.__penna.editor.selectParagraph(2));
await sleep(250);
await page.type(".comment-compose textarea", "这一段的开头可以再压缩一句，避免和下文重复。", { delay: 20 });
await page.click(".comment-compose .btn-primary");
await sleep(350);
let check = await page.evaluate(() => ({
  threads: window.__penna.comments.threads(),
  marks: window.__penna.comments.marks(),
}));
console.log("COMMENT1", JSON.stringify(check));
if (check.threads.length !== 1 || check.marks.length !== 1) throw new Error("第一条批注未落到正文与线程");
if (!check.threads[0].quote || !check.threads[0].body.includes("压缩")) throw new Error("批注引用或正文不正确");
await page.screenshot({ path: path.join(out, "940-comment-added.png") });

await page.evaluate(() => window.__penna.editor.selectParagraph(6));
await sleep(250);
await page.type(".comment-compose textarea", "这里的表格要不要补一列备注？", { delay: 20 });
await page.click(".comment-compose .btn-primary");
await sleep(350);
check = await page.evaluate(() => ({
  threads: window.__penna.comments.threads(),
  marks: window.__penna.comments.marks(),
  selected: window.__penna.comments.selection(),
}));
console.log("COMMENT2", JSON.stringify({ threads: check.threads.length, marks: check.marks.length }));
if (check.threads.length !== 2) throw new Error("第二条批注未创建");

const olderCard = await page.evaluateHandle(() => {
  const cards = [...document.querySelectorAll(".comment-card")];
  return cards[1] || cards[0];
});
await olderCard.asElement().click();
await sleep(250);
await page.evaluate(() => {
  const cards = [...document.querySelectorAll(".comment-card")];
  const target = cards.find((card) => card.classList.contains("active"));
  const reply = [...target.querySelectorAll(".comment-actions button")].find((button) => button.textContent === "回复");
  reply.click();
});
await page.waitForSelector(".comment-card.active .comment-reply-form textarea", { timeout: 3000 });
await page.type(".comment-card.active .comment-reply-form textarea", "已确认，下版补上备注列。", { delay: 20 });
await page.evaluate(() => {
  const card = document.querySelector(".comment-card.active");
  [...card.querySelectorAll(".comment-reply-form button")].find((button) => button.textContent === "回复").click();
});
await sleep(300);
await page.evaluate(() => {
  const card = document.querySelector(".comment-card.active");
  [...card.querySelectorAll(".comment-actions button")].find((button) => button.textContent === "解决").click();
});
await sleep(400);
check = await page.evaluate(() => ({
  threads: window.__penna.comments.threads(),
  marks: window.__penna.comments.marks(),
}));
console.log("REPLY_RESOLVE", JSON.stringify(check));
const firstThread = check.threads.find((item) => item.body.includes("压缩"));
if (!firstThread || firstThread.replies.length !== 1) throw new Error("回复未保存");
if (!check.threads.some((item) => item.resolved)) throw new Error("解决状态未保存");
if (!check.marks.some((item) => item.resolved)) throw new Error("解决状态未落到正文 Mark");
await page.screenshot({ path: path.join(out, "941-comment-reply-resolved.png") });

const saved = await page.evaluate(async (file) => await window.__penna.saveTo(file), packagePath);
if (!saved) throw new Error("保存批注文档失败");
await sleep(500);

await page.evaluate(async (file) => await window.__penna.openPath(file), packagePath);
await sleep(1200);
await page.waitForFunction(() => window.__penna.editor.pages() >= 1, { timeout: 30000 });
const reopened = await page.evaluate(() => ({
  threads: window.__penna.comments.threads(),
  marks: window.__penna.comments.marks(),
  state: window.__penna.state(),
}));
console.log("REOPEN", JSON.stringify({ threads: reopened.threads.length, marks: reopened.marks.length, title: reopened.state.title }));
if (reopened.threads.length !== 2 || reopened.marks.length !== 2) throw new Error("批注重开后未恢复");
const reopenedFirst = reopened.threads.find((item) => item.body.includes("压缩"));
if (!reopenedFirst || reopenedFirst.replies.length !== 1) throw new Error("批注回复重开后丢失");

await openPanel();
await page.screenshot({ path: path.join(out, "942-comment-reopen.png") });

const docxPath = path.join(out, "M4-批注-导出.docx");
const docxOk = await page.evaluate(async (file) => await window.__penna.exportDocx(file), docxPath);
if (!docxOk) throw new Error("带批注的 docx 导出失败");
await sleep(400);
const docxNotice = await page.evaluate(() => window.__penna.docxNotice());
const commentWarning = docxNotice?.items?.find((item) => item.kind === "批注");
if (!commentWarning || commentWarning.count !== 2) throw new Error("docx 导出未提示批注未写入");
console.log("DOCX COMMENT WARNING", JSON.stringify(commentWarning));
await page.screenshot({ path: path.join(out, "947-docx-comment-warning.png") });
await page.evaluate(() => window.__penna.dismissDocxNotice());
await sleep(200);

const exportHtml = await page.evaluate(async (file) => await window.__penna.exportHtmlTo(file), htmlPath);
const exportPdf = await page.evaluate(async (file) => await window.__penna.exportPdfTo(file), pdfPath);
const exportMd = await page.evaluate(async (file) => await window.__penna.exportMarkdownTo(file), markdownPath);
console.log("EXPORTS", JSON.stringify({ exportHtml, exportPdf, exportMd }));
if (!exportHtml || !exportPdf || !fs.existsSync(pdfPath)) throw new Error("PDF / HTML 导出失败");

const html = fs.readFileSync(htmlPath, "utf8");
const pageCount = (html.match(/<section class="page">/g) || []).length;
const expectedPages = await page.evaluate(() => window.__penna.editor.pages());
if (pageCount !== expectedPages) throw new Error(`HTML 页数与分页不一致：${pageCount} vs ${expectedPages}`);
if (!html.includes("page-header") || !html.includes("第 1 页 / 共")) throw new Error("HTML 缺少页眉或页码");
if (html.includes("comment-panel") || html.includes("doc-bar")) throw new Error("HTML 混入了应用界面");
if (html.includes("doc-comment") || html.includes("data-comment-id")) throw new Error("HTML 泄漏了批注标记");
const md = fs.readFileSync(markdownPath, "utf8");
if (!md.startsWith("# ") || !md.includes("## ")) throw new Error("Markdown 缺少标题层级");
if (!/\|\s*---/.test(md)) throw new Error("Markdown 缺少表格");
const pdf = fs.readFileSync(pdfPath);
if (pdf.subarray(0, 4).toString() !== "%PDF" || pdf.length < 10000) throw new Error("PDF 文件无效");
console.log("FILES", JSON.stringify({ htmlBytes: html.length, pages: pageCount, mdBytes: md.length, pdfBytes: pdf.length }));

const verify = await browser.newPage();
await verify.setViewport({ width: 900, height: 1200, deviceScaleFactor: 1 });
await verify.setContent(html, { waitUntil: "load" });
await sleep(500);
await verify.screenshot({ path: path.join(out, "943-html-export.png"), fullPage: false });
await verify.close();

await page.evaluate(() => {
  window.__pennaPrintCalled = false;
  const original = document.body.appendChild.bind(document.body);
  document.body.appendChild = (node) => {
    const result = original(node);
    if (node instanceof HTMLIFrameElement) {
      const timer = window.setInterval(() => {
        try {
          node.contentWindow.print = () => {
            window.__pennaPrintCalled = true;
            window.clearInterval(timer);
          };
        } catch {
          /* iframe 尚未就绪 */
        }
      }, 20);
      window.setTimeout(() => window.clearInterval(timer), 2000);
    }
    return result;
  };
});
await page.evaluate(() => {
  const switcher = [...document.querySelectorAll(".icon-btn")].find((item) => item.title === "导出与打印");
  switcher.click();
});
await page.waitForSelector(".doc-ribbon .rb-large", { timeout: 3000 });
await sleep(260);
await page.screenshot({ path: path.join(out, "945-print-menu.png") });
await page.evaluate(() => {
  const item = [...document.querySelectorAll(".rb-large")].find((button) => button.title === "打印");
  item.click();
});
await page.waitForFunction(() => window.__pennaPrintCalled === true, { timeout: 5000 });
const printFrames = await page.evaluate(() => document.querySelectorAll("iframe").length);
await page.waitForFunction(() => document.querySelectorAll("iframe").length === 0, { timeout: 4000 });
console.log("PRINT OK", JSON.stringify({ called: true, framesDuring: printFrames, framesLeft: 0 }));

await page.setViewport({ width: 900, height: 620, deviceScaleFactor: 1 });
await sleep(300);
await openPanel();
const panel = await page.evaluate(() => {
  const element = document.querySelector(".comment-panel");
  const rect = element.getBoundingClientRect();
  return { x: Math.round(rect.x), y: Math.round(rect.y), right: Math.round(rect.right), bottom: Math.round(rect.bottom), width: Math.round(rect.width) };
});
console.log("PANEL900", JSON.stringify(panel));
if (panel.x < 0 || panel.y < 0 || panel.right > 900 || panel.bottom > 620) throw new Error("900 下批注面板越界");
await page.screenshot({ path: path.join(out, "944-comment-900.png") });

const consoleErrors = errors.filter((text) => !text.includes("Failed to load resource"));
console.log("ERRORS", JSON.stringify(consoleErrors));
if (consoleErrors.length > 0) throw new Error("控制台错误");
console.log("M4 COMMENTS AND EXPORT E2E OK");
await browser.disconnect();
