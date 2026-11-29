import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import puppeteer from "puppeteer-core";

const requireFromSoroban = createRequire(path.resolve("..", "Soroban", "package.json"));
const JSZip = requireFromSoroban("jszip");

const root = process.cwd();
const out = process.env.PENNA_REVIEW_DIR || path.join(root, "review-1.3");
const cdp = process.env.PENNA_CDP || "http://127.0.0.1:9462";
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail = "") => {
  results.push(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) throw new Error(`断言失败：${name} ${detail}`);
};

const exported = path.join(out, "1.3-headers.docx");

const heading = (level, text) => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
const para = (text) => ({ type: "paragraph", content: [{ type: "text", text }] });
const body = "页面按 A4 排版，版心宽度与页边距都由页面设置控制，页眉页脚与正文互不重叠。";
const paras = (n) => Array.from({ length: n }, (_, index) => para(`第 ${index + 1} 段。${body.repeat(2)}`));

const initialContent = [
  heading(1, "第一章 产品概述"),
  ...paras(22),
  heading(2, "1.1 背景"),
  ...paras(8),
  heading(2, "1.2 目标"),
  ...paras(8),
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
  await sleep(1400);

  // 1. 大纲节点数量与层级
  const outline1 = await page.evaluate(() => window.__penna.editor.outline());
  check("大纲节点数量", outline1.count === 5, `count=${outline1.count}`);
  const levels = outline1.items.map((item) => item.level);
  check("大纲层级顺序", JSON.stringify(levels) === JSON.stringify([1, 2, 2, 1, 3]), JSON.stringify(levels));
  const texts = outline1.items.map((item) => item.text);
  check("大纲文字", texts[0] === "第一章 产品概述" && texts[3] === "第二章 方案设计" && texts[4] === "2.1 模块划分", JSON.stringify(texts));

  const rowCount = await page.evaluate(() => document.querySelectorAll(".outline-row").length);
  check("展开态可见节点数", rowCount === 5, `rows=${rowCount}`);

  // 2. 全部折叠 / 全部展开后可见节点数
  await page.evaluate(() => [...document.querySelectorAll(".outline-tool")].find((b) => b.title === "全部折叠")?.click());
  await sleep(200);
  const collapsedRows = await page.evaluate(() => document.querySelectorAll(".outline-row").length);
  check("折叠后可见节点数（仅根节点）", collapsedRows === 2, `rows=${collapsedRows}`);

  await page.evaluate(() => [...document.querySelectorAll(".outline-tool")].find((b) => b.title === "全部展开")?.click());
  await sleep(200);
  const expandedRows = await page.evaluate(() => document.querySelectorAll(".outline-row").length);
  check("展开后可见节点数", expandedRows === 5, `rows=${expandedRows}`);

  // 3. 点击定位：滚动位置 + current 高亮
  const beforeJump = await page.evaluate(() => document.querySelector(".paper-scroll")?.scrollTop ?? 0);
  await page.evaluate((ordinal) => window.__penna.editor.outlineJump(ordinal), 3);
  await sleep(400);
  const jumped = await page.evaluate(() => ({
    active: window.__penna.editor.outline().active,
    scrollTop: document.querySelector(".paper-scroll")?.scrollTop ?? 0,
    activeRow: document.querySelector(".outline-row.active")?.textContent?.trim() ?? "",
  }));
  check("点击定位后 current 高亮", jumped.active === 3, `active=${jumped.active}`);
  check("点击定位后滚动位置", jumped.scrollTop > beforeJump, `scrollTop=${jumped.scrollTop} before=${beforeJump}`);
  check("高亮条目文字", jumped.activeRow === "第二章 方案设计", jumped.activeRow);

  // 滚动回顶部，当前章节反选到首个标题
  await page.evaluate(() => { const s = document.querySelector(".paper-scroll"); if (s) s.scrollTop = 0; });
  await sleep(300);
  const topActive = await page.evaluate(() => window.__penna.editor.outline().active);
  check("滚动回顶后反选首章", topActive === 0, `active=${topActive}`);

  // 4. 编辑后新增标题 1.5s 内出现在树里
  const refreshed = [
    heading(1, "第一章 产品概述"),
    ...paras(22),
    heading(2, "1.1 背景"),
    ...paras(8),
    heading(2, "1.2 目标"),
    ...paras(8),
    heading(2, "1.3 边界"),
    ...paras(8),
    heading(1, "第二章 方案设计"),
    heading(3, "2.1 模块划分"),
    ...paras(20),
  ];
  await page.evaluate((content) => window.__penna.editor.setDocument({ type: "doc", content }), refreshed);
  await sleep(1500);
  const outline2 = await page.evaluate(() => window.__penna.editor.outline());
  check("新增标题后大纲刷新", outline2.count === 6, `count=${outline2.count}`);
  check("新标题出现在树里", outline2.items.some((item) => item.text === "1.3 边界"), JSON.stringify(outline2.items.map((i) => i.text)));

  // 5. 清空标题后的空状态
  const emptyContent = Array.from({ length: 6 }, (_, index) => para(`无标题段落 ${index + 1}。`));
  await page.evaluate((content) => window.__penna.editor.setDocument({ type: "doc", content }), emptyContent);
  await sleep(1000);
  const emptyOutline = await page.evaluate(() => ({
    outline: window.__penna.editor.outline(),
    empty: Boolean(document.querySelector(".outline-empty")),
    tools: [...document.querySelectorAll(".outline-tool")].map((b) => ({ title: b.title, disabled: b.disabled })),
  }));
  check("清空标题后大纲为空", emptyOutline.outline.count === 0, `count=${emptyOutline.outline.count}`);
  check("空状态引导文案", emptyOutline.empty);
  check("无标题时展开/折叠禁用", emptyOutline.tools.every((tool) => tool.disabled), JSON.stringify(emptyOutline.tools));

  // 6. 页眉规则写入页面设置并渲染
  const withHeaders = [
    heading(1, "第一章 产品概述"),
    ...paras(22),
    heading(2, "1.1 背景"),
    ...paras(40),
  ];
  await page.evaluate((content) => window.__penna.editor.setDocument({ type: "doc", content }), withHeaders);
  await sleep(1200);
  await page.evaluate(() => {
    const page = window.__penna.page();
    window.__penna.setPage({
      ...page,
      header: "默认页眉",
      headerFirst: true,
      firstHeader: "首页页眉",
      evenOdd: true,
      evenHeader: "偶数页页眉",
    });
  });
  await sleep(600);
  const pageSettings = await page.evaluate(() => window.__penna.page());
  check("页面设置带回首页不同", pageSettings.headerFirst === true && pageSettings.firstHeader === "首页页眉", JSON.stringify(pageSettings));
  check("页面设置带回奇偶页不同", pageSettings.evenOdd === true && pageSettings.evenHeader === "偶数页页眉", JSON.stringify(pageSettings));

  const domHeaders = await page.evaluate(() =>
    [...document.querySelectorAll(".page-header")].slice(0, 3).map((node) => node.textContent.replace("PENNA", "").trim())
  );
  check("首页页眉渲染", domHeaders[0] === "首页页眉", JSON.stringify(domHeaders));
  check("偶数页页眉渲染", domHeaders[1] === "偶数页页眉", JSON.stringify(domHeaders));

  // 7. 导出 docx，解压校验 header 部件与 sectPr / settings
  const exportedOk = await page.evaluate(async (file) => window.__penna.exportDocx(file), exported);
  check("导出 docx 成功", Boolean(exportedOk), String(exportedOk));
  await sleep(500);

  const zipData = fs.readFileSync(exported);
  const zip = await JSZip.loadAsync(zipData);
  const readEntry = async (name) => {
    const file = zip.file(name);
    return file ? file.async("string") : "";
  };
  const documentXml = await readEntry("word/document.xml");
  const settingsXml = await readEntry("word/settings.xml");
  const header1 = await readEntry("word/header1.xml");
  const header2 = await readEntry("word/header2.xml");
  const header3 = await readEntry("word/header3.xml");

  check("sectPr 写入 titlePg", documentXml.includes("<w:titlePg/>"));
  check("sectPr 首页页眉引用", documentXml.includes('w:type="first"') && documentXml.includes("rIdHeaderFirst"));
  check("sectPr 偶数页页眉引用", documentXml.includes('w:type="even"') && documentXml.includes("rIdHeaderEven"));
  check("settings.xml 写入 evenAndOddHeaders", settingsXml.includes("<w:evenAndOddHeaders/>"));
  check("header1.xml 默认页眉", header1.includes("默认页眉"));
  check("header2.xml 首页页眉", header2.includes("首页页眉"));
  check("header3.xml 偶数页页眉", header3.includes("偶数页页眉"));

  // 8. 自有导入回读：页眉文本与规则仍在
  const importedOk = await page.evaluate(async (file) => window.__penna.importDocx(file), exported);
  check("导入导出 docx 成功", Boolean(importedOk), String(importedOk));
  await sleep(1200);
  const reimported = await page.evaluate(() => window.__penna.page());
  check("重开后首页不同规则保留", reimported.headerFirst === true, JSON.stringify(reimported));
  check("重开后首页页眉文本保留", reimported.firstHeader === "首页页眉", JSON.stringify(reimported));
  check("重开后奇偶页不同规则保留", reimported.evenOdd === true, JSON.stringify(reimported));
  check("重开后偶数页页眉文本保留", reimported.evenHeader === "偶数页页眉", JSON.stringify(reimported));
  check("重开后默认页眉文本保留", reimported.header === "默认页眉", JSON.stringify(reimported));

  check("控制台 0 错误", errors.length === 0, errors.join("; "));

  console.log(results.map((line) => `  ${line}`).join("\n"));
  const fails = results.filter((line) => line.startsWith("FAIL")).length;
  console.log(`\n1.3 E2E: ${results.length - fails} PASS / ${fails} FAIL`);
  if (fails > 0) process.exit(1);
} catch (error) {
  console.error("1.3 E2E 失败：", error.message);
  results.forEach((line) => console.error(`  ${line}`));
  process.exit(1);
} finally {
  if (browser) await browser.disconnect();
}
