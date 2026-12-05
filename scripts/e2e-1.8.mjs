import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import puppeteer from "puppeteer-core";

const requireFromSoroban = createRequire(path.resolve("..", "Soroban", "package.json"));
const JSZip = requireFromSoroban("jszip");

const root = process.cwd();
const out = process.env.PENNA_REVIEW_DIR || path.join(root, "review-1.8");
const cdp = process.env.PENNA_CDP || "http://127.0.0.1:9462";
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail = "") => {
  results.push(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) throw new Error(`断言失败：${name} ${detail}`);
};
const para = (text) => ({ type: "paragraph", content: [{ type: "text", text }] });

function psJson(script) {
  const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    encoding: "utf8",
    windowsHide: true,
  });
  const text = (result.stdout || "").trim();
  if (!text) throw new Error(`PowerShell 无输出：${result.stderr || result.message}`);
  return JSON.parse(text);
}

let browser;
try {
  browser = await puppeteer.connect({ browserURL: cdp, defaultViewport: null });
  const pages = await browser.pages();
  const page = pages.find((item) => item.url().includes("tauri.localhost")) || pages[0];
  const errors = [];
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
  await page.reload({ waitUntil: "networkidle0" });
  await sleep(1200);

  const chip = await page.evaluate(() => document.querySelector(".version-chip")?.textContent?.trim() ?? "");
  check("欢迎页版本字符串 1.8.0", chip === "v1.8.0", chip);

  await page.evaluate(() => window.__penna.newDocument());
  await sleep(800);
  await page.waitForFunction(() => Boolean(window.__penna.editor), { timeout: 15000 });
  await page.evaluate((content) => window.__penna.editor.setDocument({ type: "doc", content }), [
    para("丙"),
    para("甲"),
    para("乙"),
  ]);
  await sleep(400);

  const setSelect = async (label, value) => page.evaluate((aria, next) => {
    const el = document.querySelector(`select[aria-label="${aria}"]`);
    if (!el) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value").set;
    setter.call(el, next);
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }, label, value);

  const setColor = async (label, value) => page.evaluate((aria, next) => {
    const el = document.querySelector(`input[type="color"][aria-label="${aria}"]`);
    if (!el) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(el, next);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }, label, value);

  check("段落组含行距控件", await page.evaluate(() => Boolean(document.querySelector('select[aria-label="行距"]'))));
  check("段落组含边框控件", await page.evaluate(() => Boolean(document.querySelector('select[aria-label="段落边框"]'))));
  check("段落组含缩进与排序", await page.evaluate(() => {
    const labels = [...document.querySelectorAll(".rb-choice")].map((node) => node.textContent?.trim());
    return ["减缩进", "加缩进", "升序 A→Z", "降序 Z→A"].every((item) => labels.includes(item));
  }));

  await page.evaluate(() => window.__penna.editor.selectBlocks(0, 2));
  await sleep(200);
  check("设置行距 2.0", await setSelect("行距", "2"));
  await sleep(300);
  await page.evaluate(() => window.__penna.editor.selectBlocks(0, 2));
  check("设置段落底纹", await setColor("段落底纹", "#ffd666"));
  await sleep(300);
  check("设置双线边框", await setSelect("段落边框", "double"));
  await sleep(300);
  const clickChoice = async (label) => page.evaluate((text) => {
    const button = [...document.querySelectorAll(".rb-choice")].find((node) => node.textContent?.trim() === text);
    if (!button) return false;
    button.click();
    return true;
  }, label);
  check("加缩进两次", (await clickChoice("加缩进")) && (await clickChoice("加缩进")));
  await sleep(400);

  const html = await page.evaluate(() => window.__penna.editor.getHtml());
  check("编辑器样式中含行距", /line-height:\s*2/.test(html), html.slice(0, 160));
  check("编辑器样式中含底纹", /FFD666/i.test(html));
  check("编辑器样式中含双线边框", /3px double/i.test(html));
  check("编辑器样式中含两倍缩进", /margin-left:\s*48px/.test(html));

  await page.evaluate(() => window.__penna.editor.selectBlocks(0, 2));
  await sleep(200);
  check("点击升序", await clickChoice("升序 A→Z"));
  await sleep(400);
  const order = await page.evaluate(() => window.__penna.editor.getText().trim().split("\n").map((line) => line.trim()).filter(Boolean));
  check("段落按拼音升序重排（丙甲乙）", order.join("") === "丙甲乙", JSON.stringify(order));

  await page.screenshot({ path: path.join(out, "1.8-paragraph.png") });

  const docxPath = path.join(out, "1.8-paragraph.docx");
  await page.evaluate((file) => window.__penna.exportDocx(file), docxPath);
  await sleep(500);
  check("导出 docx", fs.existsSync(docxPath), docxPath);
  {
    const zip = await JSZip.loadAsync(fs.readFileSync(docxPath));
    const docXml = await zip.file("word/document.xml").async("string");
    check("docx 写入行距 480", docXml.includes('w:line="480"'), docXml.match(/<w:spacing[^>]*>/)?.[0] ?? "");
    check("docx 写入底纹 FFD666", docXml.includes('w:fill="FFD666"'), docXml.match(/<w:shd[^>]*>/)?.[0] ?? "");
    check("docx 写入双线段落边框", docXml.includes("<w:pBdr>") && docXml.includes('w:val="double"'), docXml.match(/<w:pBdr[\s\S]{0,160}/)?.[0] ?? "");
    check("docx 写入缩进 840", docXml.includes('w:left="840"'), docXml.match(/<w:ind[^>]*>/)?.[0] ?? "");
  }

  const papyra = path.resolve(root, "..");
  const releaseExe = path.join(root, "src-tauri", "target", "release", "penna.exe");
  const productExe = path.join(root, "Penna.exe");
  const rootExe = path.join(papyra, "Penna.exe");
  const setupExe = path.join(root, "src-tauri", "target", "release", "bundle", "nsis", "Penna_1.8.0_x64-setup.exe");
  const infoScript = `
$paths = @('${releaseExe.replace(/'/g, "''")}', '${productExe.replace(/'/g, "''")}', '${rootExe.replace(/'/g, "''")}')
$paths | ForEach-Object { $i = Get-Item $_; [pscustomobject]@{ path = $_; fileVersion = $i.VersionInfo.FileVersion } } | ConvertTo-Json -Depth 4
`;
  const info = psJson(infoScript);
  const list = Array.isArray(info) ? info : [info];
  check("三处 exe 为 1.8.0", list.every((item) => item.fileVersion === "1.8.0"), JSON.stringify(list.map((item) => item.fileVersion)));
  const hashOf = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex").toUpperCase();
  const hashes = [releaseExe, productExe, rootExe].map(hashOf);
  check("三处 exe 哈希一致", new Set(hashes).size === 1, JSON.stringify(hashes));
  check("安装包存在", fs.existsSync(setupExe), setupExe);

  check("控制台 0 错误", errors.length === 0, errors.join("; "));
  fs.writeFileSync(path.join(out, "1.8-e2e.txt"), results.join("\n"), "utf8");
  console.log(results.map((line) => `  ${line}`).join("\n"));
  const fails = results.filter((line) => line.startsWith("FAIL")).length;
  console.log(`\n1.8 E2E: ${results.length - fails} PASS / ${fails} FAIL`);
  console.log(`EXE_HASH=${hashes[0]}`);
  if (fails) process.exit(1);
} catch (error) {
  console.error("1.8 E2E 失败：", error.message);
  results.forEach((line) => console.error(`  ${line}`));
  fs.writeFileSync(path.join(out, "1.8-e2e.txt"), results.join("\n"), "utf8");
  process.exit(1);
} finally {
  if (browser) await browser.disconnect();
}
