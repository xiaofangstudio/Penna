import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const root = process.cwd();
const out = path.join(root, "review-1.4");
fs.mkdirSync(out, { recursive: true });
const cdp = process.env.PENNA_CDP || "http://127.0.0.1:9462";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const heading = (level, text) => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
const para = (text) => ({ type: "paragraph", content: [{ type: "text", text }] });
const body = "页面按 A4 排版，版心宽度与页边距都由页面设置控制，页眉页脚与正文互不重叠，长段落自动分页。";
const p = (n) => Array.from({ length: n }, (_, i) => para(`第 ${i + 1} 段。${body.repeat(2)}`));

const richDoc = [
  heading(1, "第一章 产品概述"), ...p(14),
  heading(2, "1.1 项目背景"), ...p(8),
  heading(2, "1.2 目标与范围"), ...p(8),
  heading(1, "第二章 方案设计"), heading(3, "2.1 模块划分"), ...p(20),
];

const browser = await puppeteer.connect({ browserURL: cdp, defaultViewport: null });
const page = (await browser.pages()).find((item) => item.url().includes("1422") || item.url().includes("tauri")) || (await browser.pages())[0];
await page.waitForFunction(() => Boolean(window.__penna), { timeout: 30000 });

async function loadRich() {
  await closePagePanel();
  await page.evaluate(() => window.__penna.newDocument());
  await sleep(300);
  await page.evaluate((c) => window.__penna.editor.setDocument({ type: "doc", content: c }), richDoc);
  await sleep(1300);
}

async function openPagePanel() {
  await closePagePanel();
  await page.evaluate(() => {
    [...document.querySelectorAll(".doc-tabs button")].find((i) => i.textContent?.trim() === "布局")?.click();
  });
  await sleep(200);
  await page.evaluate(() => {
    [...document.querySelectorAll(".rb-large")].find((b) => b.title === "页眉页脚")?.click();
  });
  await sleep(350);
}

async function scrollToFooter() {
  await page.evaluate(() => {
    const footer = document.querySelector(".page-footer");
    const scroll = document.querySelector(".paper-scroll");
    if (footer && scroll) {
      const footerDocTop = footer.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop;
      scroll.scrollTop = Math.max(0, footerDocTop + scroll.getBoundingClientRect().top - (window.innerHeight - 110));
    }
  });
  await sleep(300);
  await page.evaluate(() => {
    const footer = document.querySelector(".page-footer");
    const scroll = document.querySelector(".paper-scroll");
    if (footer && scroll) {
      const footerDocTop = footer.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop;
      scroll.scrollTop = Math.max(0, footerDocTop + scroll.getBoundingClientRect().top - (window.innerHeight - 110));
    }
  });
  await sleep(200);
}

async function closePagePanel() {
  await page.evaluate(() => document.querySelector(".page-panel-head button")?.click());
  await sleep(200);
}

const shots = [
  { size: [1600, 1000], name: "footer-both-1600", setup: async () => {
    await loadRich();
    await page.evaluate(() => window.__penna.setPage({ ...window.__penna.page(), footerMode: "both", showPageNumber: true }));
    await sleep(400);
    await openPagePanel();
    await scrollToFooter();
  } },
  { size: [900, 760], name: "footer-both-900", setup: async () => {
    await loadRich();
    await page.evaluate(() => window.__penna.setPage({ ...window.__penna.page(), footerMode: "both", showPageNumber: true }));
    await sleep(400);
    await closePagePanel();
    await scrollToFooter();
  } },
  { size: [1600, 1000], name: "footer-page-1600", setup: async () => {
    await loadRich();
    await page.evaluate(() => window.__penna.setPage({ ...window.__penna.page(), footerMode: "page", showPageNumber: true }));
    await sleep(400);
    await openPagePanel();
    await scrollToFooter();
  } },
  { size: [900, 760], name: "footer-page-900", setup: async () => {
    await loadRich();
    await page.evaluate(() => window.__penna.setPage({ ...window.__penna.page(), footerMode: "page", showPageNumber: true }));
    await sleep(400);
    await closePagePanel();
    await scrollToFooter();
  } },
  { size: [1600, 1000], name: "toc-before-1600", setup: async () => {
    await loadRich();
    await page.evaluate(() => window.__penna.editor.insertToc());
    await sleep(500);
    await page.evaluate(() => {
      [...document.querySelectorAll(".doc-tabs button")].find((i) => i.textContent?.trim() === "引用")?.click();
    });
    await sleep(200);
  } },
  { size: [900, 760], name: "toc-before-900", setup: async () => {
    await loadRich();
    await page.evaluate(() => window.__penna.editor.insertToc());
    await sleep(500);
    await page.evaluate(() => {
      [...document.querySelectorAll(".doc-tabs button")].find((i) => i.textContent?.trim() === "引用")?.click();
    });
    await sleep(200);
  } },
  { size: [1600, 1000], name: "toc-after-1600", setup: async () => {
    await loadRich();
    await page.evaluate(() => window.__penna.editor.insertToc());
    await sleep(500);
    await page.evaluate(() => window.__penna.editor.setHeadingText(1, "1.1 背景与目标"));
    await sleep(300);
    await page.evaluate(() => window.__penna.editor.refreshToc());
    await sleep(600);
    await page.evaluate(() => {
      [...document.querySelectorAll(".doc-tabs button")].find((i) => i.textContent?.trim() === "引用")?.click();
    });
    await sleep(200);
  } },
  { size: [900, 760], name: "toc-after-900", setup: async () => {
    await loadRich();
    await page.evaluate(() => window.__penna.editor.insertToc());
    await sleep(500);
    await page.evaluate(() => window.__penna.editor.setHeadingText(1, "1.1 背景与目标"));
    await sleep(300);
    await page.evaluate(() => window.__penna.editor.refreshToc());
    await sleep(600);
    await page.evaluate(() => {
      [...document.querySelectorAll(".doc-tabs button")].find((i) => i.textContent?.trim() === "引用")?.click();
    });
    await sleep(200);
  } },
];

for (const shot of shots) {
  await page.setViewport({ width: shot.size[0], height: shot.size[1], deviceScaleFactor: 1 });
  await sleep(200);
  await shot.setup();
  await sleep(300);
  const file = path.join(out, `${shot.name}.png`);
  await page.screenshot({ path: file });
  console.log("SHOT", shot.name, shot.size.join("x"));
}

await closePagePanel();
await browser.disconnect();
console.log("SHOTS DONE");
