import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import puppeteer from "puppeteer-core";

const requireFromSoroban = createRequire(path.resolve("..", "Soroban", "package.json"));
const JSZip = requireFromSoroban("jszip");

const root = process.cwd();
const out = process.env.PENNA_REVIEW_DIR || path.join(root, "review-1.9");
const cdp = process.env.PENNA_CDP || "http://127.0.0.1:9462";
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail = "") => {
  results.push(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) throw new Error(`断言失败：${name} ${detail}`);
};

function psJson(script) {
  const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    encoding: "utf8",
    windowsHide: true,
  });
  const text = (result.stdout || "").trim();
  if (!text) throw new Error(`PowerShell 无输出：${result.stderr || result.message}`);
  return JSON.parse(text);
}

const run = (text, marks) => ({ type: "paragraph", content: [{ type: "text", text, marks }] });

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
  check("欢迎页版本字符串 1.9.0", chip === "v1.9.0", chip);

  await page.evaluate(() => window.__penna.newDocument());
  await sleep(800);
  await page.waitForFunction(() => Boolean(window.__penna.editor), { timeout: 15000 });
  await page.evaluate((content) => window.__penna.editor.setDocument({ type: "doc", content }), [
    run("轮廓文字", [{ type: "textFx", attrs: { outline: true, fxColor: "#b42318" } }]),
    run("阴影文字", [{ type: "textFx", attrs: { shadow: true, fxColor: "#222733" } }]),
    run("发光文字", [{ type: "textFx", attrs: { glow: true, fxColor: "#0e9f6e" } }]),
  ]);
  await sleep(500);

  check("功能区含文字效果组", await page.evaluate(() => {
    const labels = [...document.querySelectorAll(".rb-choice")].map((node) => node.textContent?.trim());
    return ["轮廓", "阴影", "发光", "清除效果"].every((item) => labels.includes(item));
  }));

  const html = await page.evaluate(() => window.__penna.editor.getHtml());
  check("轮廓渲染为空心描边", /-webkit-text-stroke/.test(html), html.match(/<span[^>]*data-fx-outline[^>]*>/)?.[0] ?? html.slice(0, 160));
  check("阴影渲染 text-shadow", /text-shadow/.test(html));
  check("发光带效果色", /text-shadow:[^;\"]*6px/i.test(html) && /rgb\(14, 159, 110\)/i.test(html), html.match(/text-shadow:[^;\"]*/)?.[0] ?? "");

  await page.screenshot({ path: path.join(out, "1.9-texteffect.png") });

  const docxPath = path.join(out, "1.9-texteffect.docx");
  await page.evaluate((file) => window.__penna.exportDocx(file), docxPath);
  await sleep(500);
  check("导出 docx", fs.existsSync(docxPath), docxPath);
  {
    const zip = await JSZip.loadAsync(fs.readFileSync(docxPath));
    const docXml = await zip.file("word/document.xml").async("string");
    check("docx 写入 w:outline", docXml.includes("<w:outline/>"));
    check("docx 写入 w:shadow", docXml.includes("<w:shadow/>"));
    check("docx 写入发光边框 w:bdr", /<w:bdr w:val="single"[^>]*w:color="0E9F6E"/.test(docXml), docXml.match(/<w:bdr[^>]*>/)?.[0] ?? "");
  }

  const papyra = path.resolve(root, "..");
  const releaseExe = path.join(root, "src-tauri", "target", "release", "penna.exe");
  const productExe = path.join(root, "Penna.exe");
  const rootExe = path.join(papyra, "Penna.exe");
  const setupExe = path.join(root, "src-tauri", "target", "release", "bundle", "nsis", "Penna_1.9.0_x64-setup.exe");
  const infoScript = `
$paths = @('${releaseExe.replace(/'/g, "''")}', '${productExe.replace(/'/g, "''")}', '${rootExe.replace(/'/g, "''")}')
$paths | ForEach-Object { $i = Get-Item $_; [pscustomobject]@{ path = $_; fileVersion = $i.VersionInfo.FileVersion } } | ConvertTo-Json -Depth 4
`;
  const info = psJson(infoScript);
  const list = Array.isArray(info) ? info : [info];
  check("三处 exe 为 1.9.0", list.every((item) => item.fileVersion === "1.9.0"), JSON.stringify(list.map((item) => item.fileVersion)));
  const hashOf = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex").toUpperCase();
  const hashes = [releaseExe, productExe, rootExe].map(hashOf);
  check("三处 exe 哈希一致", new Set(hashes).size === 1, JSON.stringify(hashes));
  check("安装包存在", fs.existsSync(setupExe), setupExe);

  check("控制台 0 错误", errors.length === 0, errors.join("; "));
  fs.writeFileSync(path.join(out, "1.9-e2e.txt"), results.join("\n"), "utf8");
  console.log(results.map((line) => `  ${line}`).join("\n"));
  const fails = results.filter((line) => line.startsWith("FAIL")).length;
  console.log(`\n1.9 E2E: ${results.length - fails} PASS / ${fails} FAIL`);
  console.log(`EXE_HASH=${hashes[0]}`);
  if (fails) process.exit(1);
} catch (error) {
  console.error("1.9 E2E 失败：", error.message);
  results.forEach((line) => console.error(`  ${line}`));
  fs.writeFileSync(path.join(out, "1.9-e2e.txt"), results.join("\n"), "utf8");
  process.exit(1);
} finally {
  if (browser) await browser.disconnect();
}
