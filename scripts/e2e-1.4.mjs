import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import puppeteer from "puppeteer-core";

const requireFromSoroban = createRequire(path.resolve("..", "Soroban", "package.json"));
const JSZip = requireFromSoroban("jszip");

const root = process.cwd();
const out = process.env.PENNA_REVIEW_DIR || path.join(root, "review-1.4");
const cdp = process.env.PENNA_CDP || "http://127.0.0.1:9462";
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail = "") => {
  results.push(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) throw new Error(`断言失败：${name} ${detail}`);
};

const bothDocx = path.join(out, "1.4-footer-both.docx");
const pageDocx = path.join(out, "1.4-footer-page.docx");
const noneDocx = path.join(out, "1.4-footer-none.docx");

const heading = (level, text) => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
const para = (text) => ({ type: "paragraph", content: [{ type: "text", text }] });
const body = "页面按 A4 排版，版心宽度与页边距都由页面设置控制，页眉页脚与正文互不重叠，长段落自动分页。";
const paras = (n) => Array.from({ length: n }, (_, index) => para(`第 ${index + 1} 段。${body.repeat(2)}`));

const initialContent = [
  heading(1, "第一章 产品概述"),
  ...paras(20),
  heading(2, "1.1 背景"),
  ...paras(12),
  heading(1, "第二章 方案设计"),
  heading(3, "2.1 模块划分"),
  ...paras(30),
];

let browser;
try {
  browser = await puppeteer.connect({ browserURL: cdp, defaultViewport: null });
  const pages = await browser.pages();
  const page = pages.find((item) => item.url().includes("1422")) || pages[0];
  const errors = [];
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("pageerror", (error) => errors.push(String(error)));

  await page.waitForFunction(() => Boolean(window.__penna), { timeout: 30000 });
  await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });

  await page.evaluate(() => window.__penna.newDocument());
  await sleep(800);
  await page.waitForFunction(() => Boolean(window.__penna.editor), { timeout: 15000 });

  await page.evaluate((content) => window.__penna.editor.setDocument({ type: "doc", content }), initialContent);
  await sleep(1300);

  // 1. 页脚模式：both → 导出断言 PAGE / NUMPAGES 域结构
  await page.evaluate(() => {
    const current = window.__penna.page();
    window.__penna.setPage({ ...current, footerMode: "both", showPageNumber: true });
  });
  await sleep(400);
  const bothSettings = await page.evaluate(() => window.__penna.page());
  check("both 模式写入页面设置", bothSettings.footerMode === "both", JSON.stringify(bothSettings.footerMode));
  const bothPreview = await page.evaluate(() => document.querySelector(".page-footer")?.textContent?.trim() ?? "");
  check("both 模式编辑器预演页码", /第\s*1\s*页\s*\/\s*共\s*\d+\s*页/.test(bothPreview), bothPreview);

  const exportedBoth = await page.evaluate(async (file) => window.__penna.exportDocx(file), bothDocx);
  check("导出 both 页脚 docx", Boolean(exportedBoth), String(exportedBoth));
  await sleep(400);

  let zip = await JSZip.loadAsync(fs.readFileSync(bothDocx));
  const readEntry = async (name) => { const file = zip.file(name); return file ? file.async("string") : ""; };
  const footerBoth = await readEntry("word/footer1.xml");
  check("both 页脚部件存在", footerBoth.includes("<w:ftr"), footerBoth.slice(0, 80));
  check("PAGE 域 begin", footerBoth.includes('<w:fldChar w:fldCharType="begin"/>'));
  check("PAGE 域 instrText", /<w:instrText[^>]*>\s*PAGE\s*<\/w:instrText>/.test(footerBoth));
  check("PAGE 域 separate", footerBoth.includes('<w:fldChar w:fldCharType="separate"/>'));
  check("PAGE 域 end", footerBoth.includes('<w:fldChar w:fldCharType="end"/>'));
  check("NUMPAGES 域存在", footerBoth.includes("NUMPAGES"));
  check("both 页脚含两段域", (footerBoth.match(/fldCharType="begin"/g) ?? []).length === 2, `begins=${(footerBoth.match(/fldCharType="begin"/g) ?? []).length}`);

  // 2. 纯页码模式：只有 PAGE，无 NUMPAGES
  await page.evaluate(() => {
    const current = window.__penna.page();
    window.__penna.setPage({ ...current, footerMode: "page", showPageNumber: true });
  });
  await sleep(400);
  const pagePreview = await page.evaluate(() => document.querySelector(".page-footer")?.textContent?.trim() ?? "");
  check("纯页码模式预演值", /^\d+$/.test(pagePreview), pagePreview);
  const exportedPage = await page.evaluate(async (file) => window.__penna.exportDocx(file), pageDocx);
  check("导出纯页码 docx", Boolean(exportedPage), String(exportedPage));
  await sleep(400);
  zip = await JSZip.loadAsync(fs.readFileSync(pageDocx));
  const footerPageXml = await (zip.file("word/footer1.xml") ? zip.file("word/footer1.xml").async("string") : "");
  check("纯页码含 PAGE 域", footerPageXml.includes("PAGE"));
  check("纯页码无 NUMPAGES", !footerPageXml.includes("NUMPAGES"));

  // 3. 关闭模式：无页脚部件
  await page.evaluate(() => {
    const current = window.__penna.page();
    window.__penna.setPage({ ...current, footerMode: "none", showPageNumber: false });
  });
  await sleep(400);
  const nonePreview = await page.evaluate(() => document.querySelector(".page-footer")?.textContent?.trim() ?? "");
  check("关闭模式无页脚预演", nonePreview === "", nonePreview);
  const exportedNone = await page.evaluate(async (file) => window.__penna.exportDocx(file), noneDocx);
  check("导出关闭页脚 docx", Boolean(exportedNone), String(exportedNone));
  await sleep(400);
  zip = await JSZip.loadAsync(fs.readFileSync(noneDocx));
  const noneFooter = zip.file("word/footer1.xml");
  const noneDocXml = await (zip.file("word/document.xml") ? zip.file("word/document.xml").async("string") : "");
  check("关闭模式无 footer 部件", !noneFooter);
  check("关闭模式无 footerReference", !noneDocXml.includes("footerReference"));

  // 4. 自有导入回读 both 规则
  const importedOk = await page.evaluate(async (file) => window.__penna.importDocx(file), bothDocx);
  check("导入 both docx 成功", Boolean(importedOk), String(importedOk));
  await sleep(1200);
  const reimported = await page.evaluate(() => window.__penna.page());
  check("重开后 footerMode 保留", reimported.footerMode === "both", JSON.stringify(reimported.footerMode));
  check("重开后页脚模板保留", reimported.footer.includes("{page}") && reimported.footer.includes("{pages}"), JSON.stringify(reimported.footer));

  // 5. 目录：插入 → 改标题 → 更新目录 → 条目文本与页码刷新
  await page.evaluate((content) => window.__penna.editor.setDocument({ type: "doc", content }), initialContent);
  await sleep(1200);
  const insertResult = await page.evaluate(() => window.__penna.editor.insertToc());
  check("插入目录", insertResult === "inserted", insertResult);
  await sleep(500);
  const tocBefore = await page.evaluate(() => window.__penna.editor.tocInfo());
  check("目录块数量", tocBefore.count === 1, `blocks=${tocBefore.count}`);
  check("目录条目数等于标题数", tocBefore.items.length === 4, `items=${tocBefore.items.length}`);
  const beforeTexts = tocBefore.items.map((item) => item.text);
  check("目录初始条目文本", beforeTexts.includes("1.1 背景"), JSON.stringify(beforeTexts));

  // 改标题文字（第 2 个标题，ordinal=1）
  const renamed = await page.evaluate(() => window.__penna.editor.setHeadingText(1, "1.1 背景与目标"));
  check("标题文字已改写", renamed);
  await sleep(300);

  // 点引用页签 → 更新目录按钮
  await page.evaluate(() => {
    [...document.querySelectorAll(".doc-tabs button")].find((i) => i.textContent?.trim() === "引用")?.click();
  });
  await sleep(200);
  const updateDisabled = await page.evaluate(() =>
    [...document.querySelectorAll(".rb-large")].find((b) => b.title === "更新目录")?.disabled
  );
  check("有标题时更新目录可用", updateDisabled === false, `disabled=${updateDisabled}`);
  await page.evaluate(() => [...document.querySelectorAll(".rb-large")].find((b) => b.title === "更新目录")?.click());
  await sleep(600);

  const tocAfter = await page.evaluate(() => window.__penna.editor.tocInfo());
  const afterTexts = tocAfter.items.map((item) => item.text);
  check("更新后目录条目数", tocAfter.items.length === 4, `items=${tocAfter.items.length}`);
  check("更新后条目文本刷新", afterTexts.includes("1.1 背景与目标") && !afterTexts.includes("1.1 背景"), JSON.stringify(afterTexts));
  check("目录条目带页码", tocAfter.items.every((item) => Number(item.page) >= 1), JSON.stringify(tocAfter.items.map((i) => i.page)));
  const toast = await page.evaluate(() => document.querySelector(".doc-toast")?.textContent?.trim() ?? "");
  check("更新后条目数反馈", /\d+\s*个标题/.test(toast), toast);

  // 6. 无标题时更新目录禁用
  const emptyContent = [para("纯正文，没有任何标题。"), ...paras(6)];
  await page.evaluate((content) => window.__penna.editor.setDocument({ type: "doc", content }), emptyContent);
  await sleep(900);
  await page.evaluate(() => {
    [...document.querySelectorAll(".doc-tabs button")].find((i) => i.textContent?.trim() === "引用")?.click();
  });
  await sleep(200);
  const emptyDisabled = await page.evaluate(() =>
    [...document.querySelectorAll(".rb-large")].find((b) => b.title === "更新目录")?.disabled
  );
  check("无标题时更新目录禁用", emptyDisabled === true, `disabled=${emptyDisabled}`);

  check("控制台 0 错误", errors.length === 0, errors.join("; "));

  console.log(results.map((line) => `  ${line}`).join("\n"));
  const fails = results.filter((line) => line.startsWith("FAIL")).length;
  console.log(`\n1.4 E2E: ${results.length - fails} PASS / ${fails} FAIL`);
  if (fails > 0) process.exit(1);
} catch (error) {
  console.error("1.4 E2E 失败：", error.message);
  results.forEach((line) => console.error(`  ${line}`));
  process.exit(1);
} finally {
  if (browser) await browser.disconnect();
}
