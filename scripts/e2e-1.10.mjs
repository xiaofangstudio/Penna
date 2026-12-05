import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import puppeteer from "puppeteer-core";

const requireFromSoroban = createRequire(path.resolve("..", "Soroban", "package.json"));
const JSZip = requireFromSoroban("jszip");

const root = process.cwd();
const out = process.env.PENNA_REVIEW_DIR || path.join(root, "review-1.10");
const cdp = process.env.PENNA_CDP || "http://127.0.0.1:9462";
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail = "") => {
  results.push(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) throw new Error(`断言失败：${name} ${detail}`);
};
const item = (text) => ({ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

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
  check("欢迎页版本字符串 1.10.0", chip === "v1.10.0", chip);

  await page.evaluate(() => window.__penna.newDocument());
  await sleep(800);
  await page.waitForFunction(() => Boolean(window.__penna.editor), { timeout: 15000 });
  await page.evaluate((content) => window.__penna.editor.setDocument({ type: "doc", content }), [
    { type: "bulletList", attrs: { bulletChar: "▪" }, content: [item("方块符号项"), item("第二项")] },
    { type: "orderedList", attrs: { numFormat: "cjk" }, content: [item("中文编号一"), item("中文编号二")] },
    { type: "paragraph", content: [{ type: "text", text: "收尾段落" }] },
  ]);
  await sleep(500);

  check("功能区含项目符号库与编号库", await page.evaluate(() => {
    return Boolean(document.querySelector('select[aria-label="项目符号库"]')) && Boolean(document.querySelector('select[aria-label="编号库"]'));
  }));

  const html = await page.evaluate(() => window.__penna.editor.getHtml());
  check("项目符号渲染为 ▪", html.includes('data-list-char="▪"'), html.match(/<ul[^>]*>/)?.[0] ?? "");
  check("编号格式渲染为中文", html.includes('data-num-format="cjk"'), html.match(/<ol[^>]*>/)?.[0] ?? "");

  await page.screenshot({ path: path.join(out, "1.10-lists.png") });

  const docxPath = path.join(out, "1.10-lists.docx");
  await page.evaluate((file) => window.__penna.exportDocx(file), docxPath);
  await sleep(500);
  check("导出 docx", fs.existsSync(docxPath), docxPath);
  {
    const zip = await JSZip.loadAsync(fs.readFileSync(docxPath));
    const docXml = await zip.file("word/document.xml").async("string");
    check("docx 项目符号为 ▪", docXml.includes(">▪ ") && docXml.includes("方块符号项"), docXml.match(/<w:t[^>]*>▪[^<]*/)?.[0] ?? "");
    check("docx 中文编号为 一、", docXml.includes(">一、") && docXml.includes(">二、") && docXml.includes("中文编号二"), docXml.match(/<w:t[^>]*>[一二]、[^<]*/g)?.join("|") ?? "");
  }

  const papyra = path.resolve(root, "..");
  const releaseExe = path.join(root, "src-tauri", "target", "release", "penna.exe");
  const productExe = path.join(root, "Penna.exe");
  const rootExe = path.join(papyra, "Penna.exe");
  const setupExe = path.join(root, "src-tauri", "target", "release", "bundle", "nsis", "Penna_1.10.0_x64-setup.exe");
  const infoScript = `
$paths = @('${releaseExe.replace(/'/g, "''")}', '${productExe.replace(/'/g, "''")}', '${rootExe.replace(/'/g, "''")}')
$paths | ForEach-Object { $i = Get-Item $_; [pscustomobject]@{ path = $_; fileVersion = $i.VersionInfo.FileVersion } } | ConvertTo-Json -Depth 4
`;
  const info = psJson(infoScript);
  const list = Array.isArray(info) ? info : [info];
  check("三处 exe 为 1.10.0", list.every((entry) => entry.fileVersion === "1.10.0"), JSON.stringify(list.map((entry) => entry.fileVersion)));
  const hashOf = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex").toUpperCase();
  const hashes = [releaseExe, productExe, rootExe].map(hashOf);
  check("三处 exe 哈希一致", new Set(hashes).size === 1, JSON.stringify(hashes));
  check("安装包存在", fs.existsSync(setupExe), setupExe);

  check("控制台 0 错误", errors.length === 0, errors.join("; "));
  fs.writeFileSync(path.join(out, "1.10-e2e.txt"), results.join("\n"), "utf8");
  console.log(results.map((line) => `  ${line}`).join("\n"));
  const fails = results.filter((line) => line.startsWith("FAIL")).length;
  console.log(`\n1.10 E2E: ${results.length - fails} PASS / ${fails} FAIL`);
  console.log(`EXE_HASH=${hashes[0]}`);
  if (fails) process.exit(1);
} catch (error) {
  console.error("1.10 E2E 失败：", error.message);
  results.forEach((line) => console.error(`  ${line}`));
  fs.writeFileSync(path.join(out, "1.10-e2e.txt"), results.join("\n"), "utf8");
  process.exit(1);
} finally {
  if (browser) await browser.disconnect();
}
