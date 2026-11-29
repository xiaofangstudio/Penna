import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "review-features");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const checks = [];
const check = (ok, message) => {
  assert.ok(ok, message);
  checks.push(message);
};

fs.mkdirSync(out, { recursive: true });
const cdp = process.env.PENNA_CDP;
const browser = cdp
  ? await puppeteer.connect({ browserURL: cdp, defaultViewport: null })
  : await puppeteer.launch({
      executablePath: "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
      headless: "new",
      args: ["--no-sandbox", "--disable-gpu", "--hide-scrollbars"],
    });
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
await page.goto("http://127.0.0.1:1422/", { waitUntil: "networkidle0" });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: "networkidle0" });
await page.waitForSelector('[data-phase="welcome"]', { timeout: 10000 });
await page.click(".welcome-hero .btn-primary");
await page.waitForSelector('[data-phase="editor"]', { timeout: 10000 });
await page.evaluate(() => {
  const editor = document.querySelector(".penna-prose");
  if (editor) editor.innerHTML = "<h1>像 Word 一样干活</h1><p>功能区的页签不是装饰：每一条命令都要落到真实的文档模型上。</p>";
});
await sleep(350);

const tabs = await page.evaluate(() => [...document.querySelectorAll(".doc-tabs button")].map((node) => node.textContent?.trim()));
check(tabs.length === 7, "七个页签：开始 / 插入 / 布局 / 引用 / 审阅 / 视图 / 导出");
check(tabs.join("/") === "开始/插入/布局/引用/审阅/视图/导出", "页签顺序正确");
const header = await page.evaluate(() => Math.round(document.querySelector(".doc-header")?.getBoundingClientRect().height || 0));
check(header === 147, "1600 宽头部高度 147px");

const home = await page.evaluate(() => ({
  labels: [...document.querySelectorAll(".doc-ribbon.is-home .format-group")].map((node) => node.getAttribute("data-label")),
  buttons: document.querySelectorAll(".doc-ribbon.is-home .tool-btn").length,
  bar: Math.round(document.querySelector(".doc-ribbon.is-home .format-bar")?.getBoundingClientRect().height || 0),
}));
check(home.labels.length === 6, "开始页签有 6 个格式分组");
check(home.buttons >= 20, "开始页签暴露全部真实格式按钮");
check(home.bar >= 54, "开始页签格式条铺满功能区");

const clickTab = async (name) => {
  await page.evaluate((tabName) => {
    const button = [...document.querySelectorAll(".doc-tabs button")].find((node) => node.textContent?.trim() === tabName);
    button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  }, name);
  await sleep(180);
};

const groupCounts = {};
for (const tab of ["插入", "布局", "引用", "审阅", "视图", "导出"]) {
  await clickTab(tab);
  groupCounts[tab] = await page.evaluate(() => ({
    groups: document.querySelectorAll(".doc-ribbon .rb-group").length,
    buttons: document.querySelectorAll(".doc-ribbon .rb-large, .doc-ribbon .rb-choice").length,
  }));
}
check(groupCounts["插入"].groups === 3, "插入页签 3 个分组");
check(groupCounts["布局"].groups === 4, "布局页签 4 个分组");
check(groupCounts["引用"].groups === 3, "引用页签 3 个分组");
check(groupCounts["审阅"].groups === 3, "审阅页签 3 个分组");
check(groupCounts["视图"].groups === 3, "视图页签 3 个分组");
check(groupCounts["导出"].groups === 3, "导出页签 3 个分组");
check(Object.values(groupCounts).reduce((sum, item) => sum + item.buttons, 0) >= 24, "其余页签共 24+ 个命令按钮");

await clickTab("布局");
const original = await page.evaluate(() => {
  const rect = document.querySelector(".page-card")?.getBoundingClientRect();
  return { width: Math.round(rect.width), height: Math.round(rect.height) };
});
check(original.width === 794 && original.height === 1123, "默认 A4 纸张 794×1123");
await page.evaluate(() => {
  const button = [...document.querySelectorAll(".doc-ribbon .rb-choice")].find((node) => node.textContent?.trim() === "A5");
  button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
});
await sleep(300);
const a5 = await page.evaluate(() => {
  const rect = document.querySelector(".page-card")?.getBoundingClientRect();
  return { width: Math.round(rect.width), height: Math.round(rect.height) };
});
check(Math.abs(a5.width - 559) <= 2 && Math.abs(a5.height - 794) <= 2, "点击 A5 后纸张真实变为 559×794");
await page.evaluate(() => {
  const button = [...document.querySelectorAll(".doc-ribbon .rb-choice")].find((node) => node.textContent?.trim() === "横向");
  button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
});
await sleep(300);
const landscape = await page.evaluate(() => {
  const rect = document.querySelector(".page-card")?.getBoundingClientRect();
  return { width: Math.round(rect.width), height: Math.round(rect.height) };
});
check(landscape.width > landscape.height, "横向按钮真实交换纸张宽高");
await page.evaluate(() => {
  const button = [...document.querySelectorAll(".doc-ribbon .rb-choice")].find((node) => node.textContent?.trim() === "A4");
  button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
});
await sleep(300);

await clickTab("引用");
await page.evaluate(() => {
  const button = [...document.querySelectorAll(".doc-ribbon .rb-large")].find((node) => node.textContent?.includes("脚注与题注"));
  button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
});
await sleep(250);
const reference = await page.evaluate(() => Boolean(document.querySelector('[data-panel="reference"], .reference-panel, .reference-drawer')));
check(reference, "引用页签能打开脚注题注面板");
await page.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));

await clickTab("审阅");
await page.evaluate(() => {
  const button = [...document.querySelectorAll(".doc-ribbon .rb-large")].find((node) => node.textContent?.includes("批注面板"));
  button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
});
await sleep(250);
const comments = await page.evaluate(() => Boolean(document.querySelector(".comment-panel")));
check(comments, "审阅页签能打开批注面板");
await page.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));

await clickTab("视图");
const nav = await page.evaluate(() => [...document.querySelectorAll(".doc-ribbon .rb-choice")].map((node) => ({ text: node.textContent?.trim(), disabled: node.hasAttribute("disabled") })));
check(nav.some((item) => item.text === "首页" && item.disabled), "单页文档首页按钮禁用");
check(nav.some((item) => item.text === "末页" && item.disabled), "单页文档末页按钮禁用");

await clickTab("开始");
await page.setViewport({ width: 900, height: 760, deviceScaleFactor: 1 });
await sleep(400);
const small = await page.evaluate(() => ({
  scroll: document.body.scrollWidth,
  width: window.innerWidth,
  header: Math.round(document.querySelector(".doc-header")?.getBoundingClientRect().height || 0),
  tabs: [...document.querySelectorAll(".doc-tabs button")].every((node) => node.getBoundingClientRect().height > 0),
}));
check(small.scroll === small.width, "900 宽无横向溢出");
check(small.header === 147, "900 宽头部高度仍为 147px");
check(small.tabs, "900 宽七个页签仍可见");
await page.screenshot({ path: path.join(out, "penna-1.2-900.png") });

await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
await sleep(300);
await page.screenshot({ path: path.join(out, "penna-1.2-features.png") });
for (const tab of ["插入", "布局", "引用", "审阅", "视图", "导出"]) {
  await clickTab(tab);
  await page.screenshot({ path: path.join(out, `penna-1.2-${tab}.png`) });
}
await clickTab("开始");
await sleep(200);
const deepLegend = await page.evaluate(() => [...document.querySelectorAll(".doc-ribbon.is-home .format-group")].map((node) => node.getAttribute("data-label")));
check(deepLegend.join("/") === "字符/字号/对齐/文字效果/列表/对象", "开始页签六组标签完整");
const homeLegend = await page.evaluate(() => [...document.querySelectorAll(".doc-ribbon.is-home .rb-group-label")].map((node) => node.textContent?.trim()));
check(homeLegend.join("/") === "段落/样式/文档部件/审阅", "开始页签新增四组命令");

if (cdp) await browser.disconnect(); else await browser.close();
fs.writeFileSync(path.join(out, "penna-1.2-features.txt"), `${checks.map((line, index) => `${String(index + 1).padStart(2, "0")} PASS · ${line}`).join("\n")}\n\n合计 ${checks.length} PASS / 0 FAIL\n`, "utf8");
console.log(checks.map((line, index) => `${String(index + 1).padStart(2, "0")} PASS · ${line}`).join("\n"));
console.log(`\n${checks.length} PASS / 0 FAIL`);
