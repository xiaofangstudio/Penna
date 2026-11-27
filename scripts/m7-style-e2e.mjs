import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const root = process.cwd();
const out = process.env.PENNA_REVIEW_DIR || path.join(root, "review-0.8.0");
fs.mkdirSync(out, { recursive: true });
const cdp = process.env.PENNA_CDP || "http://127.0.0.1:9465";
const savePath = path.join(out, "M7-样式集.docx");
const htmlPath = path.join(out, "M7-样式集.html");
const docxPath = path.join(out, "M7-样式集-导出.docx");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const browser = await puppeteer.connect({ browserURL: cdp, defaultViewport: null });
const page = (await browser.pages()).find((item) => item.url().includes("1422") || item.url().includes("tauri")) || (await browser.pages())[0];
const errors = [];
page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
page.on("pageerror", (error) => errors.push(String(error)));
await page.waitForFunction(() => Boolean(window.__penna), { timeout: 30000 });
await page.evaluate(() => localStorage.removeItem("penna:styles:v1"));
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForFunction(() => Boolean(window.__penna), { timeout: 30000 });
await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
await page.evaluate(() => window.__penna.newDocument());
await sleep(500);

const document = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "0.9.0 文档格式与样式集" }] },
    { type: "paragraph", content: [{ type: "text", text: "正文第一段：样式集让同类段落一次套用，改一处即全篇同步。" }] },
    { type: "paragraph", content: [{ type: "text", text: "摘要段落：用于开篇概述，字号略小、行距更松。" }] },
    { type: "paragraph", content: [{ type: "text", text: "第二段摘要：多段选中后一次套用，保持同样的字号与色彩。" }] },
    {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            {
              type: "tableCell",
              attrs: { colspan: 1, rowspan: 1, colwidth: null },
              content: [{ type: "paragraph", content: [{ type: "text", text: "表格内段落也可套用样式" }] }],
            },
          ],
        },
      ],
    },
    { type: "paragraph", content: [{ type: "text", text: "结尾：删除样式会清除全篇同编号段落的样式属性。" }] },
  ],
};
await page.evaluate((doc) => window.__penna.editor.setDocument(doc), document);
await sleep(700);

const json = () => page.evaluate(() => window.__penna.editor.getJSON());
const clickText = (selector, text) => page.evaluate((sel, value) => {
  const nodes = [...document.querySelectorAll(sel)];
  const target = nodes.find((node) => node.textContent?.includes(value));
  if (target instanceof HTMLElement) { target.click(); return true; }
  return false;
}, selector, text);
const openStyleMenu = async () => {
  await page.click(".style-trigger");
  await sleep(220);
};
const openStylePanel = async () => {
  await openStyleMenu();
  const ok = await clickText(".style-menu-foot button", "管理样式");
  await sleep(300);
  if (!ok) throw new Error("没有打开样式集面板");
  await page.waitForSelector(".style-panel", { timeout: 3000 });
};
const fieldInput = (label) => page.evaluate((name) => {
  const field = [...document.querySelectorAll(".style-field")].find((item) => item.querySelector("span")?.textContent === name);
  return field ? field.querySelector("input, select")?.className ?? "found" : null;
}, label);
const setField = async (label, value) => {
  const ok = await page.evaluate((name, next) => {
    const field = [...document.querySelectorAll(".style-field")].find((item) => item.querySelector("span")?.textContent === name);
    const input = field?.querySelector("input, select");
    if (!(input instanceof HTMLInputElement) && !(input instanceof HTMLSelectElement)) return false;
    const prototype = input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
    setter?.call(input, String(next));
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }, label, value);
  if (!ok) throw new Error(`找不到字段：${label}`);
  await sleep(80);
};

if (!(await page.evaluate(() => window.__penna.editor.selectBlocks(2, 3)))) throw new Error("无法选中摘要段落");
await sleep(150);
await openStyleMenu();
await page.screenshot({ path: path.join(out, "970-style-menu.png") });
if (!(await clickText(".style-menu-custom .style-item", "摘要"))) throw new Error("菜单没有自定义摘要样式");
await sleep(500);
let doc = await json();
for (const index of [2, 3]) {
  const attrs = doc.content[index]?.attrs;
  if (attrs?.customStyle?.id !== "ps-abstract") throw new Error(`第 ${index} 段没有套用摘要样式`);
}
const trigger = await page.$eval(".style-trigger span", (node) => node.textContent);
if (trigger !== "摘要") throw new Error(`样式标签没有切换，实际 ${trigger}`);
const fontSize = await page.evaluate(() => getComputedStyle(document.querySelectorAll(".penna-prose p")[1]).fontSize);
if (fontSize !== "14px") throw new Error(`摘要字号没有生效，实际 ${fontSize}`);

await openStylePanel();
await page.screenshot({ path: path.join(out, "971-style-panel.png") });
if (!(await clickText(".style-list-item", "摘要"))) throw new Error("样式列表没有摘要");
await sleep(200);
await setField("字号", "15");
if (!(await clickText(".style-panel-actions button", "保存修改"))) throw new Error("没有保存修改按钮");
await sleep(500);
doc = await json();
if (doc.content[2]?.attrs?.customStyle?.fontSize !== 15) throw new Error("修改摘要字号没有同步到文档");
const updatedSize = await page.evaluate(() => getComputedStyle(document.querySelectorAll(".penna-prose p")[1]).fontSize);
if (updatedSize !== "15px") throw new Error(`摘要改字号后画布没有更新，实际 ${updatedSize}`);
await clickText(".style-panel-head button", "");
await sleep(200);

if (!(await page.evaluate(() => window.__penna.editor.selectBlocks(1, 1)))) throw new Error("无法选正文第一段");
await sleep(120);
await openStyleMenu();
if (!(await clickText(".style-menu-custom .style-item", "摘要"))) throw new Error("正文段套用摘要失败");
await sleep(300);
await openStyleMenu();
if (!(await clickText(".style-item.level-0", "正文"))) throw new Error("没有切回正文");
await sleep(300);
doc = await json();
if (doc.content[1]?.attrs?.customStyle) throw new Error("切回正文后仍残留自定义样式");
const normalSize = await page.evaluate(() => getComputedStyle(document.querySelectorAll(".penna-prose p")[0]).fontSize);
if (normalSize === "15px") throw new Error("切回正文后字号没有恢复");

await openStylePanel();
if (!(await clickText(".style-list-new", "新建样式"))) throw new Error("没有新建设样按钮");
await sleep(120);
await setField("名称", "小注");
if (!(await clickText(".style-panel-actions button", "保存到样式集"))) throw new Error("没有保存到样式集按钮");
await sleep(300);
const savedNew = await page.evaluate(() => ({
  name: document.querySelector(".style-form input")?.value,
  selected: document.querySelector(".style-list-item.active")?.textContent ?? "",
}));
if (savedNew.name !== "小注" || !savedNew.selected.includes("小注")) throw new Error(`新建样式保存后没有保持选中 ${JSON.stringify(savedNew)}`);
if (!(await clickText(".style-panel-actions button", "删除样式"))) throw new Error("新建样式后删除按钮不可用");
await sleep(100);
if (!(await clickText(".style-panel-actions button", "再次点击确认删除"))) throw new Error("删除小注没有进入确认态");
await sleep(250);
const afterRemove = await page.evaluate(() => localStorage.getItem("penna:styles:v1") ?? "");
if (afterRemove.includes("小注")) throw new Error("小注删除后仍留在样式集");
await clickText(".style-panel-head button", "");
await sleep(180);

if (!(await page.evaluate(() => window.__penna.editor.selectBlocks(5, 5)))) throw new Error("无法选表格后的结尾段");
await sleep(120);
await openStylePanel();
if (!(await clickText(".style-list-new", "新建样式"))) throw new Error("没有新建设样按钮");
await sleep(150);
await setField("名称", "重点");
await setField("基于", "h2");
await setField("字号", "19");
await setField("颜色", "#b42318");
if (!(await page.evaluate(() => {
  const button = [...document.querySelectorAll(".style-toggles button")].find((item) => item.textContent?.includes("加粗"));
  if (button instanceof HTMLElement) { button.click(); return true; }
  return false;
}))) throw new Error("没有加粗开关");
await sleep(120);
await page.screenshot({ path: path.join(out, "972-style-new.png") });
if (!(await clickText(".style-panel-actions button", "应用到选区"))) throw new Error("没有应用按钮");
await sleep(500);
doc = await json();
const target = doc.content[5];
if (target?.type !== "heading" || target?.attrs?.level !== 2) throw new Error("重点样式没有转换为标题 2");
if (target?.attrs?.customStyle?.name !== "重点" || target?.attrs?.customStyle?.bold !== true) throw new Error("重点样式属性未写入");
if (target?.attrs?.customStyle?.color !== "#b42318") throw new Error("重点样式颜色未写入");

await page.screenshot({ path: path.join(out, "973-style-applied.png") });
await page.setViewport({ width: 900, height: 760, deviceScaleFactor: 1 });
await sleep(300);
await openStylePanel();
await page.screenshot({ path: path.join(out, "974-style-panel-900.png") });
const panelBox = await page.$eval(".style-panel", (node) => {
  const rect = node.getBoundingClientRect();
  return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
});
if (panelBox.left < 0 || panelBox.right > 900 || panelBox.top < 0 || panelBox.bottom > 760) throw new Error(`900 宽样式面板越界 ${JSON.stringify(panelBox)}`);
await clickText(".style-panel-head button", "");
await sleep(150);
await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });

const saved = await page.evaluate((target) => window.__penna.saveTo(target), savePath);
if (!saved || !fs.existsSync(savePath)) throw new Error("保存 .docx 失败");
await page.evaluate((target) => window.__penna.openPath(target), savePath);
await sleep(900);
doc = await json();
if (doc.content[2]?.attrs?.customStyle?.fontSize !== 15) throw new Error("重开后摘要样式丢失");
if (doc.content[5]?.attrs?.customStyle?.name !== "重点") throw new Error("重开后重点样式丢失");

await page.evaluate((target) => window.__penna.exportHtmlTo(target), htmlPath);
await page.evaluate((target) => window.__penna.exportDocx(target), docxPath);
if (!fs.existsSync(htmlPath) || !fs.existsSync(docxPath)) throw new Error("导出文件缺失");
const html = fs.readFileSync(htmlPath, "utf8");
if (!html.includes('data-style-name="摘要"') || !/font-size:\s*15px/.test(html)) throw new Error("HTML 没有保留摘要样式");
if (!html.includes('data-style-name="重点"') || !html.includes("rgb(180, 35, 24)")) throw new Error("HTML 没有保留重点样式");
await openStylePanel();
if (!(await clickText(".style-list-item", "引文"))) throw new Error("没有引文样式可删除");
await sleep(150);
if (!(await clickText(".style-panel-actions button", "删除样式"))) throw new Error("没有删除按钮");
await sleep(120);
if (!(await clickText(".style-panel-actions button", "再次点击确认删除"))) throw new Error("删除没有进入确认态");
await sleep(300);
const stored = await page.evaluate(() => localStorage.getItem("penna:styles:v1") ?? "");
if (stored.includes("ps-quote")) throw new Error("删除样式后仍留在样式集");
await clickText(".style-panel-head button", "");
await sleep(200);
await page.evaluate(() => window.__penna.editor.selectParagraph(5));
await sleep(150);
await page.keyboard.press("ArrowRight");
await sleep(2000);
await page.screenshot({ path: path.join(out, "975-style-final.png") });

if (errors.length) throw new Error(`控制台错误：${errors.join(" | ")}`);
console.log(JSON.stringify({ stylePanel: panelBox, fontSize: updatedSize, saved: saved.bytes, html: fs.statSync(htmlPath).size, docx: fs.statSync(docxPath).size }));
console.log("M7 STYLE E2E OK");
await browser.disconnect();
