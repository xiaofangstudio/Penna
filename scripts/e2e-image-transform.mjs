import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import puppeteer from "puppeteer-core";

const requireFromSoroban = createRequire(path.resolve("..", "Soroban", "package.json"));
const JSZip = requireFromSoroban("jszip");

const cdp = process.env.PENNA_CDP || "http://127.0.0.1:9460";
const out = path.resolve("review-features");
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail = "") => {
  results.push(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) throw new Error(`断言失败：${name} ${detail}`);
};

let browser;
try {
  browser = await puppeteer.connect({ browserURL: cdp, defaultViewport: null });
  const page = (await browser.pages()).find((item) => item.url().includes("1422") || item.url().includes("tauri")) || (await browser.pages())[0];
  page.on("dialog", (dialog) => void dialog.accept());
  const errors = [];
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.waitForFunction(() => Boolean(window.__penna), { timeout: 30000 });
  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
  await page.evaluate(() => window.__penna.newDocument());
  await sleep(400);
  const original = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 240;
    const ctx = canvas.getContext("2d");
    const g = ctx.createLinearGradient(0, 0, 400, 240);
    g.addColorStop(0, "#1f6feb");
    g.addColorStop(0.55, "#2da44e");
    g.addColorStop(1, "#f2b705");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 400, 240);
    ctx.fillStyle = "#fff";
    ctx.font = "700 54px sans-serif";
    ctx.fillText("ROTATE", 42, 142);
    ctx.fillStyle = "rgba(255,255,255,.6)";
    ctx.font = "20px sans-serif";
    ctx.fillText("Penna image transform", 44, 184);
    const src = canvas.toDataURL("image/png");
    window.__penna.editor.setDocument({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "图片旋转与翻转验收：导出的 Word 应与屏幕一致。" }] },
        { type: "image", attrs: { src, width: 300, height: 200, align: "center" } },
        { type: "paragraph", content: [{ type: "text", text: "图片下方保留一段正文，方便观察版心与对齐。" }] },
      ],
    });
    return src;
  });
  await sleep(800);
  check("图片已插入", (await page.evaluate(() => document.querySelectorAll("img.doc-image").length)) === 1);
  await page.click("img.doc-image");
  await sleep(500);
  const toolbar = await page.evaluate(() => {
    const button = [...document.querySelectorAll(".format-bar button")].find((item) => (item.getAttribute("title") || "") === "图片设置");
    button?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    button?.click();
    return Boolean(button);
  });
  check("图片设置入口可用", toolbar);
  await sleep(500);
  check("旋转面板出现", await page.evaluate(() => Boolean(document.querySelector(".image-transform"))));
  await page.screenshot({ path: path.join(out, "penna-image-transform.png") });
  const before = await page.evaluate(() => {
    const img = document.querySelector("img.doc-image");
    return { src: img.getAttribute("src")?.slice(0, 40), w: img.getAttribute("width"), h: img.getAttribute("height") };
  });
  await page.evaluate(() => {
    const button = [...document.querySelectorAll(".image-transform button")].find((item) => item.getAttribute("title") === "顺时针旋转 90°");
    button?.click();
  });
  await sleep(1200);
  const after = await page.evaluate(() => {
    const nodes = [];
    window.__penna.editor.getJSON().content?.forEach((node) => { if (node.type === "image") nodes.push(node.attrs); });
    const img = document.querySelector("img.doc-image");
    return {
      attrs: nodes[0],
      domWidth: img?.getAttribute("width"),
      domHeight: img?.getAttribute("height"),
      natural: img ? [img.naturalWidth, img.naturalHeight] : null,
    };
  });
  check("旋转 90° 写入节点", before.w !== after.domWidth && after.domWidth === "200" && after.domHeight === "333", `宽高 ${after.domWidth}×${after.domHeight}`);
  check("像素真的旋转了", after.attrs?.rotation === 90 && after.natural?.[0] === 240 && after.natural?.[1] === 400, JSON.stringify(after.natural));
  await page.evaluate(() => {
    const button = [...document.querySelectorAll(".image-transform button")].find((item) => item.getAttribute("title") === "水平翻转");
    button?.click();
  });
  await sleep(900);
  check("水平翻转可叠加", await page.evaluate(() => {
    const nodes = [];
    window.__penna.editor.getJSON().content?.forEach((node) => { if (node.type === "image") nodes.push(node.attrs); });
    return nodes[0]?.rotation === 90 && nodes[0]?.flipH === true;
  }));
  await page.evaluate(() => {
    const button = [...document.querySelectorAll(".image-transform button")].find((item) => (item.textContent || "").trim() === "还原");
    button?.click();
  });
  await sleep(800);
  const restored = await page.evaluate(() => {
    const nodes = [];
    window.__penna.editor.getJSON().content?.forEach((node) => { if (node.type === "image") nodes.push(node.attrs); });
    const img = document.querySelector("img.doc-image");
    return { attrs: nodes[0], src: img?.getAttribute("src") };
  });
  check("还原回原图方向", restored.attrs?.rotation === 0 && restored.attrs?.flipH === false && restored.attrs?.flipV === false);
  check("还原使用原图数据", restored.src === original);

  await page.evaluate(() => {
    const button = [...document.querySelectorAll(".image-transform button")].find((item) => item.getAttribute("title") === "顺时针旋转 90°");
    button?.click();
  });
  await sleep(1000);
  const docxPath = path.join(out, "penna-rotate.docx");
  await page.evaluate((target) => window.__penna.exportDocx(target), docxPath);
  await sleep(1200);
  const bytes = fs.readFileSync(docxPath);
  check("导出 docx 成功", bytes.length > 5000, `${bytes.length} B`);
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file("word/document.xml").async("string");
  const extent = xml.match(/<wp:extent cx="(\d+)" cy="(\d+)"\/>/);
  check("docx 画布尺寸与旋转后一致", extent?.[1] === "1905000" && extent?.[2] === "3171825", `${extent?.[1]}×${extent?.[2]}`);
  const media = Object.keys(zip.files).filter((name) => name.startsWith("word/media/"));
  check("docx 内嵌旋转后的图片", media.length === 1, media.join(", "));
  const png = await zip.file(media[0]).async("nodebuffer");
  const pngW = png.readUInt32BE(16);
  const pngH = png.readUInt32BE(20);
  check("docx 图片像素为 240×400", pngW === 240 && pngH === 400, `${pngW}×${pngH}`);

  check("控制台无错误", errors.length === 0, errors.slice(0, 3).join(" | "));
} catch (error) {
  results.push(`FAIL EXCEPTION — ${error?.stack || String(error)}`);
  console.error(error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.disconnect().catch(() => undefined);
  fs.writeFileSync(path.join(out, "penna-features.txt"), `Penna 图片变换烟测\n${results.join("\n")}\n`, "utf8");
  console.log(results.join("\n"));
}
