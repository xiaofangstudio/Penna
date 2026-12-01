import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const root = process.cwd();
const out = path.join(root, "review-1.5");
fs.mkdirSync(out, { recursive: true });
const cdp = process.env.PENNA_CDP || "http://127.0.0.1:9462";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const para = (text) => ({ type: "paragraph", content: [{ type: "text", text }] });
const baseline = [
  para("基线甲：这一段是未改动的原始正文，用来对照修订标记。"),
  para("待删除段落一：这一段被标记为删除修订，文字保留并显示删除线。"),
  para("基线乙：这一段同样保持原样，作为未改动内容对照。"),
  para("待删除段落二：这一段也是删除修订，接受后会真正移除。"),
];
const INS1 = "插入段一：这一段是插入修订，以下划线标注。";
const INS2 = "插入段二：这一段是第二条插入修订。";

const browser = await puppeteer.connect({ browserURL: cdp, defaultViewport: null });
const page = (await browser.pages()).find((item) => item.url().includes("1422") || item.url().includes("tauri")) || (await browser.pages())[0];
await page.waitForFunction(() => Boolean(window.__penna), { timeout: 30000 });

async function closePanels() {
  await page.evaluate(() => document.querySelector(".page-panel-head button")?.click());
  await sleep(150);
}

async function openReviewTab() {
  await page.evaluate(() => {
    [...document.querySelectorAll(".doc-tabs button")].find((i) => i.textContent?.trim() === "审阅")?.click();
  });
  await sleep(200);
}

async function buildTracked() {
  await closePanels();
  await page.evaluate(() => window.__penna.newDocument());
  await sleep(300);
  await page.evaluate((c) => window.__penna.editor.setDocument({ type: "doc", content: c }), baseline);
  await sleep(900);
  await page.evaluate(() => window.__penna.editor.revisionSetAuthor("测试作者"));
  await page.evaluate(() => window.__penna.setPage({ ...window.__penna.page(), trackChanges: true }));
  await sleep(200);
  await page.evaluate(([ins1, ins2]) => {
    window.__penna.editor.selectParagraph(1);
    window.__penna.editor.revisionMarkDel();
    window.__penna.editor.selectParagraph(3);
    window.__penna.editor.revisionMarkDel();
    window.__penna.editor.revisionTrackInsert(ins1);
    window.__penna.editor.revisionTrackInsert(ins2);
    window.__penna.editor.focus("end");
  }, [INS1, INS2]);
  await sleep(500);
  await openReviewTab();
}

async function openPanel() {
  await page.evaluate(() => {
    [...document.querySelectorAll(".rb-large, .rb-choice, .rb-button")].find((b) => b.title === "修订列表" || b.textContent?.trim() === "修订列表")?.click();
  });
  await sleep(350);
}

const shots = [
  { size: [1600, 1000], name: "rev-on-1600", setup: async () => { await buildTracked(); } },
  { size: [900, 760], name: "rev-on-900", setup: async () => { await buildTracked(); } },
  { size: [1600, 1000], name: "rev-panel-1600", setup: async () => { await buildTracked(); await openPanel(); } },
  { size: [900, 760], name: "rev-panel-900", setup: async () => { await buildTracked(); await openPanel(); } },
  { size: [1600, 1000], name: "rev-accepted-1600", setup: async () => {
    await buildTracked();
    await page.evaluate(() => window.__penna.editor.revisionAcceptAll());
    await sleep(300);
  } },
  { size: [900, 760], name: "rev-accepted-900", setup: async () => {
    await buildTracked();
    await page.evaluate(() => window.__penna.editor.revisionAcceptAll());
    await sleep(300);
  } },
  { size: [1600, 1000], name: "rev-off-1600", setup: async () => {
    await closePanels();
    await page.evaluate(() => window.__penna.newDocument());
    await sleep(300);
    await page.evaluate(() => window.__penna.setPage({ ...window.__penna.page(), trackChanges: false }));
    await page.evaluate((t) => window.__penna.editor.setText(t), "关闭修订后的普通正文：直接输入不再产生任何插入或删除标记，原有修订也不会被改动。");
    await sleep(300);
    await openReviewTab();
  } },
  { size: [900, 760], name: "rev-off-900", setup: async () => {
    await closePanels();
    await page.evaluate(() => window.__penna.newDocument());
    await sleep(300);
    await page.evaluate(() => window.__penna.setPage({ ...window.__penna.page(), trackChanges: false }));
    await page.evaluate((t) => window.__penna.editor.setText(t), "关闭修订后的普通正文：直接输入不再产生任何插入或删除标记，原有修订也不会被改动。");
    await sleep(300);
    await openReviewTab();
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

await closePanels();
await browser.disconnect();
console.log("SHOTS DONE");
