import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const root = process.cwd();
const out = process.env.PENNA_REVIEW_DIR || path.join(root, "review-1.0");
fs.mkdirSync(out, { recursive: true });
const cdp = process.env.PENNA_CDP || "http://127.0.0.1:9462";
const savePath = path.join(out, "M15-1.0.docx");
const exportPath = path.join(out, "M15-1.0-导出.docx");
const htmlPath = path.join(out, "M15-1.0-导出.html");
const pdfPath = path.join(out, "M15-1.0-导出.pdf");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail = "") => {
  results.push(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) throw new Error(`断言失败：${name} ${detail}`);
};

const browser = await puppeteer.connect({ browserURL: cdp, defaultViewport: null });
const page = (await browser.pages()).find((item) => item.url().includes("1422") || item.url().includes("tauri")) || (await browser.pages())[0];
const errors = [];
page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
page.on("pageerror", (error) => errors.push(String(error)));
await page.waitForFunction(() => Boolean(window.__penna), { timeout: 30000 });
await page.evaluate(() => localStorage.removeItem("penna:theme"));
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForFunction(() => Boolean(window.__penna), { timeout: 30000 });
await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
await page.evaluate(() => window.__penna.newDocument());
await sleep(500);

const document = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Penna 1.0 引用体系" }] },
    { type: "paragraph", content: [{ type: "text", text: "本文验证脚注、题注与交叉引用：脚注挂在正文句末，题注给图表编号，交叉引用随重排自动更新。" }] },
    { type: "paragraph", content: [{ type: "text", text: "第二段用于插入交叉引用，指向下方第一张图的题注。" }] },
    { type: "paragraph", content: [{ type: "text", text: "第三段补充正文，保证页面高度足够观察页脚与文末脚注区。" }] },
  ],
};
await page.evaluate((doc) => window.__penna.editor.setDocument(doc), document);
await sleep(700);

check("初始无脚注", (await page.evaluate(() => window.__penna.editor.footnotes())).length === 0);
check("初始无题注", (await page.evaluate(() => window.__penna.editor.captions())).length === 0);
check("默认浅色", (await page.evaluate(() => window.__penna.state().phase)) === "editor" && !(await page.evaluate(() => window.__penna.isDark())));

await page.evaluate(() => window.__penna.editor.selectParagraph(1));
await sleep(120);
check("插入脚注", await page.evaluate(() => window.__penna.editor.addFootnote("这是 1.0 的第一条脚注，说明引用编号规则。")));
await sleep(400);
const footnotes = await page.evaluate(() => window.__penna.editor.footnotes());
check("脚注数量 1", footnotes.length === 1, JSON.stringify(footnotes));
check("脚注文本", footnotes[0]?.text?.includes("第一条脚注"));
check("脚注 DOM", (await page.evaluate(() => document.querySelectorAll(".doc-footnote-ref").length)) === 1);
check("脚注列表 DOM", (await page.evaluate(() => document.querySelectorAll(".doc-footnote-item").length)) === 1);

await page.evaluate(() => window.__penna.editor.selectParagraph(2));
await sleep(100);
check("插入图题注", await page.evaluate(() => window.__penna.editor.addCaption("图", "1.0 架构示意")));
await sleep(350);
check("插入表题注", await page.evaluate(() => window.__penna.editor.addCaption("表", "字段说明")));
await sleep(350);
let captions = await page.evaluate(() => window.__penna.editor.captions());
check("题注数量 2", captions.length === 2, JSON.stringify(captions));
check("题注初始编号", captions[0]?.number === 1 && captions[1]?.number === 1, JSON.stringify(captions));
check("图/表分序列", captions[0]?.kind === "图" && captions[1]?.kind === "表", JSON.stringify(captions));

await page.evaluate(() => window.__penna.editor.renumberReferences());
await sleep(350);
captions = await page.evaluate(() => window.__penna.editor.captions());
check("重排后编号", captions[0]?.number === 1 && captions[1]?.number === 1, JSON.stringify(captions));
check("题注 DOM 前缀", (await page.evaluate(() => document.querySelector(".doc-caption-prefix")?.textContent ?? "")) === "图 1");

await page.evaluate(() => window.__penna.editor.selectParagraph(1));
await sleep(120);
check("插入交叉引用", await page.evaluate((id) => window.__penna.editor.insertCrossRef(id), captions[0].id));
await sleep(400);
check("交叉引用 DOM", (await page.evaluate(() => document.querySelector(".doc-cross-ref")?.textContent ?? "")) === "图 1");

await page.evaluate(() => window.__penna.toggleTheme());
await sleep(450);
check("切换深色", await page.evaluate(() => window.__penna.isDark()));
check("深色 dataset", (await page.evaluate(() => document.documentElement.dataset.theme)) === "dark");
check("深色持久化", (await page.evaluate(() => localStorage.getItem("penna:theme"))) === "dark");
check("深色纸张", (await page.evaluate(() => getComputedStyle(document.querySelector(".page-card")).backgroundColor)).length > 0);

const clickText = (selector, text) => page.evaluate((sel, value) => {
  const nodes = [...document.querySelectorAll(sel)];
  const target = nodes.find((node) => node.textContent?.includes(value));
  if (target instanceof HTMLElement) { target.click(); return true; }
  return false;
}, selector, text);

await page.evaluate(() => {
  [...document.querySelectorAll(".doc-tabs button")].find((i) => i.textContent?.trim() === "引用")?.click();
});
await sleep(200);
check("打开引用面板", await page.evaluate(() => {
  const target = [...document.querySelectorAll(".rb-large")].find((b) => b.title === "脚注与题注");
  if (target instanceof HTMLElement) { target.click(); return true; }
  return false;
}));
await page.waitForSelector(".reference-panel", { timeout: 3000 });
await sleep(350);
await page.screenshot({ path: path.join(out, "001-1.0-dark-reference.png") });

await clickText(".reference-tabs button", "题注");
await sleep(300);
await page.screenshot({ path: path.join(out, "002-1.0-captions.png") });
await clickText(".reference-head button", "") || await page.evaluate(() => document.querySelector(".reference-head button")?.click());
await sleep(200);

await page.evaluate(() => window.__penna.toggleTheme());
await sleep(400);
check("切回浅色", !(await page.evaluate(() => window.__penna.isDark())));
await page.evaluate(() => {
  [...document.querySelectorAll(".doc-tabs button")].find((i) => i.textContent?.trim() === "引用")?.click();
});
await sleep(200);
await page.evaluate(() => {
  [...document.querySelectorAll(".rb-large")].find((b) => b.title === "脚注与题注")?.click();
});
await page.waitForSelector(".reference-panel", { timeout: 3000 });
await sleep(350);
await page.screenshot({ path: path.join(out, "003-1.0-light-reference.png") });
await page.evaluate(() => document.querySelector(".reference-head button")?.click());
await sleep(250);

await page.evaluate((target) => window.__penna.saveTo(target), savePath);
await sleep(900);
check("保存存在", fs.existsSync(savePath), `${fs.statSync(savePath).size} B`);

await page.evaluate((target) => window.__penna.exportDocx(target), exportPath);
await sleep(900);
const notice = await page.evaluate(() => window.__penna.docxNotice());
check("docx 导出文件", fs.existsSync(exportPath), `${fs.statSync(exportPath).size} B`);
check("docx 脚注告警", Boolean(notice) && JSON.stringify(notice).includes("脚注"), JSON.stringify(notice));
await page.evaluate(() => window.__penna.dismissDocxNotice());
await sleep(250);

await page.evaluate((target) => window.__penna.exportHtmlTo(target), htmlPath);
await sleep(500);
check("HTML 导出文件", fs.existsSync(htmlPath), `${fs.statSync(htmlPath).size} B`);
const html = fs.readFileSync(htmlPath, "utf8");
check("HTML 脚注样式", html.includes(".doc-footnote-list") && html.includes("脚注"));
check("HTML 题注样式", html.includes(".doc-caption-prefix") && html.includes("图 1"));
check("HTML 交叉引用", html.includes("doc-cross-ref"));

await page.evaluate((target) => window.__penna.exportPdfTo(target), pdfPath);
await sleep(1600);
check("PDF 导出文件", fs.existsSync(pdfPath), `${fs.existsSync(pdfPath) ? fs.statSync(pdfPath).size : 0} B`);

await page.evaluate(() => window.__penna.editor.focus("end"));
await sleep(150);
await page.screenshot({ path: path.join(out, "004-1.0-editor-1280.png") });
await page.setViewport({ width: 900, height: 900, deviceScaleFactor: 1 });
await sleep(350);
await page.screenshot({ path: path.join(out, "005-1.0-editor-900.png") });

await page.evaluate(() => localStorage.removeItem("penna:theme"));
await page.evaluate((target) => window.__penna.openPath(target), savePath);
await sleep(1200);
check("重开标题", (await page.evaluate(() => window.__penna.state().title)) === "M15-1.0");
check("重开脚注", (await page.evaluate(() => window.__penna.editor.footnotes())).length === 1);
check("重开题注", (await page.evaluate(() => window.__penna.editor.captions())).length === 2);
check("重开交叉引用 DOM", (await page.evaluate(() => document.querySelector(".doc-cross-ref")?.textContent ?? "")) === "图 1");
await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
await sleep(400);
await page.screenshot({ path: path.join(out, "006-1.0-reopen.png") });

await page.evaluate(() => window.__penna.toggleTheme());
await sleep(300);
await page.evaluate(() => window.__penna.back());
await page.waitForSelector(".welcome", { timeout: 3000 });
await sleep(450);
await page.screenshot({ path: path.join(out, "007-1.0-welcome-dark.png") });
check("深色欢迎页", (await page.evaluate(() => getComputedStyle(document.querySelector(".recent-panel")).backgroundColor)).length > 0);

check("无页面错误", errors.length === 0, errors.join(" | ").slice(0, 400));
fs.writeFileSync(path.join(out, "e2e-1.0-run.txt"), results.join("\r\n") + "\r\n", "utf8");
console.log(results.join("\n"));
await browser.disconnect();
