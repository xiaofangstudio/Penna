import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import puppeteer from "puppeteer-core";

const requireFromSoroban = createRequire(path.resolve("..", "Soroban", "package.json"));
const JSZip = requireFromSoroban("jszip");

const root = process.cwd();
const out = process.env.PENNA_REVIEW_DIR || path.join(root, "review-1.12");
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
  const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", windowsHide: true });
  const text = (result.stdout || "").trim();
  if (!text) throw new Error(`PowerShell 无输出：${result.stderr || result.message}`);
  return JSON.parse(text);
}

let browser;
try {
  browser = await puppeteer.connect({ browserURL: cdp, defaultViewport: null });
  const pages = await browser.pages();
  const page = pages.find((entry) => entry.url().includes("tauri.localhost")) || pages[0];
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  await page.reload({ waitUntil: "networkidle0" });
  await sleep(1200);

  const chip = await page.evaluate(() => document.querySelector(".version-chip")?.textContent?.trim() ?? "");
  check("欢迎页版本字符串 1.12.0", chip === "v1.12.0", chip);

  await page.evaluate(() => window.__penna.newDocument());
  await sleep(1000);
  await page.waitForFunction(() => Boolean(window.__penna.editor), { timeout: 15000 });

  const fit = await page.evaluate(() => {
    const rib = document.querySelector(".doc-ribbon");
    const rb = rib.getBoundingClientRect();
    const all = [...rib.querySelectorAll("button, select, input")].filter((c) => !c.closest(".para-pop"));
    const clipped = all.filter((c) => {
      const b = c.getBoundingClientRect();
      return b.right > rb.right + 1 || b.left < rb.left - 1 || b.bottom > rb.bottom + 1 || b.top < rb.top - 1;
    }).map((c) => (c.textContent || c.getAttribute("aria-label") || "").trim().slice(0, 10));
    return { clipped, overX: rib.scrollWidth - rib.clientWidth, overY: rib.scrollHeight - rib.clientHeight, h: Math.round(rb.height) };
  });
  check("1280 宽无控件被裁", fit.clipped.length === 0, JSON.stringify(fit));
  check("功能区无横向溢出", fit.overX <= 1, `scrollWidth-clientWidth=${fit.overX}`);
  check("功能区无纵向溢出", fit.overY <= 1, `scrollHeight-clientHeight=${fit.overY}`);

  await page.evaluate(() => [...document.querySelectorAll(".rb-choice")].find((b) => b.textContent.trim() === "段落…")?.click());
  await sleep(300);
  check("段落弹层可见", await page.evaluate(() => {
    const pop = document.querySelector(".para-pop");
    if (!pop) return false;
    const r = pop.getBoundingClientRect();
    return r.width > 200 && r.bottom <= window.innerHeight && r.right <= window.innerWidth;
  }));

  await page.evaluate(() => window.__penna.editor.selectBlocks(0, 1));
  await sleep(150);
  await page.evaluate(() => {
    const el = document.querySelector('select[aria-label="行距"]');
    const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value").set;
    set.call(el, "2");
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await sleep(250);
  const html = await page.evaluate(() => window.__penna.editor.getHtml());
  check("行距写入编辑器", /line-height:\s*2/.test(html));

  await page.evaluate(() => window.__penna.editor.setDocument({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "表格与链接验收" }] }] }));
  await sleep(200);
  await page.evaluate(() => document.querySelector(".doc-tabs button:nth-child(2)")?.click());
  await sleep(400);
  await page.evaluate(() => [...document.querySelectorAll(".doc-ribbon .rb-large")].find((b) => b.textContent.trim() === "表格")?.click());
  await sleep(600);
  const rowsBefore = await page.evaluate(() => document.querySelectorAll(".ProseMirror table tr").length);
  await page.evaluate(() => { const btn = [...document.querySelectorAll(".doc-ribbon .rb-large")].find((b) => b.textContent.includes("表格工具")); btn?.click(); });
  await sleep(300);
  check("表格工具浮层可见", await page.evaluate(() => {
    const pop = document.querySelector(".table-pop");
    if (!pop) return false;
    const r = pop.getBoundingClientRect();
    return r.width > 250 && r.bottom <= window.innerHeight && r.right <= window.innerWidth;
  }));
  await page.evaluate(() => { const btn = [...document.querySelectorAll(".table-pop .rb-choice")].find((b) => b.textContent.trim() === "下方插入"); btn?.click(); });
  await sleep(400);
  const rowsAfter = await page.evaluate(() => document.querySelectorAll(".ProseMirror table tr").length);
  check("表格新增一行", rowsAfter === rowsBefore + 1, `${rowsBefore} -> ${rowsAfter}`);

  await page.evaluate(() => { const btn = [...document.querySelectorAll(".table-pop .rb-choice")].find((b) => b.textContent.trim() === "删除行"); btn?.click(); });
  await sleep(300);
  check("表格删除一行", (await page.evaluate(() => document.querySelectorAll(".ProseMirror table tr").length)) === rowsBefore);

  await page.evaluate(() => {
    window.__penna.editor.setDocument({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "点这里访问官网" }] }] });
    window.__penna.editor.selectBlocks(0, 1);
  });
  await sleep(300);
  await page.evaluate(() => [...document.querySelectorAll(".doc-ribbon .rb-large")].find((b) => b.textContent.includes("超链接"))?.click());
  await sleep(300);
  await page.evaluate(() => {
    const input = document.querySelector(".link-pop .rb-text-input");
    const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    set.call(input, "https://example.com");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await sleep(200);
  await page.evaluate(() => { const btn = [...document.querySelectorAll(".link-pop .rb-choice")].find((b) => b.textContent.trim() === "应用"); btn?.click(); });
  await sleep(400);
  const linkedHtml = await page.evaluate(() => window.__penna.editor.getHtml());
  check("超链接写入编辑器", /<a[^>]+href="https:\/\/example\.com"/.test(linkedHtml), linkedHtml.slice(0, 120));

  await page.screenshot({ path: path.join(out, "1.12-fit-1280.png") });

  await page.evaluate(() => window.__penna.editor.setDocument({
    type: "doc",
    content: [
      { type: "bulletList", attrs: { bulletChar: "▪" }, content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "方块项" }] }] }] },
      { type: "paragraph", content: [{ type: "text", text: "正文" }] },
    ],
  }));
  await sleep(400);
  const docxPath = path.join(out, "1.12-fit.docx");
  await page.evaluate((file) => window.__penna.exportDocx(file), docxPath);
  await sleep(500);
  check("导出 docx", fs.existsSync(docxPath), docxPath);
  const zip = await JSZip.loadAsync(fs.readFileSync(docxPath));
  const docXml = await zip.file("word/document.xml").async("string");
  check("docx 保留项目符号", docXml.includes(">▪ "));

  const releaseExe = path.join(root, "src-tauri", "target", "release", "penna.exe");
  const productExe = path.join(root, "Penna.exe");
  const rootExe = path.join(root, "..", "Penna.exe");
  const setupExe = path.join(root, "src-tauri", "target", "release", "bundle", "nsis", "Penna_1.12.0_x64-setup.exe");
  const infoScript = `
$paths = @('${releaseExe.replace(/'/g, "''")}', '${productExe.replace(/'/g, "''")}', '${rootExe.replace(/'/g, "''")}')
$paths | ForEach-Object { $i = Get-Item $_; [pscustomobject]@{ path = $_; fileVersion = $i.VersionInfo.FileVersion } } | ConvertTo-Json -Depth 4
`;
  const info = psJson(infoScript);
  const list = Array.isArray(info) ? info : [info];
  check("三处 exe 为 1.12.0", list.every((entry) => entry.fileVersion === "1.12.0"), JSON.stringify(list.map((entry) => entry.fileVersion)));
  const hashOf = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex").toUpperCase();
  const hashes = [releaseExe, productExe, rootExe].map(hashOf);
  check("三处 exe 哈希一致", new Set(hashes).size === 1, JSON.stringify(hashes));
  check("安装包存在", fs.existsSync(setupExe), setupExe);
  check("控制台 0 错误", errors.length === 0, errors.join("; "));

  fs.writeFileSync(path.join(out, "1.12-e2e.txt"), results.join("\n"), "utf8");
  console.log(results.map((line) => `  ${line}`).join("\n"));
  const fails = results.filter((line) => line.startsWith("FAIL")).length;
  console.log(`\n1.12 E2E: ${results.length - fails} PASS / ${fails} FAIL`);
  console.log(`EXE_HASH=${hashes[0]}`);
  if (fails) process.exit(1);
} catch (error) {
  console.error("1.12 E2E 失败：", error.message);
  results.forEach((line) => console.error(`  ${line}`));
  fs.writeFileSync(path.join(out, "1.12-e2e.txt"), results.join("\n"), "utf8");
  process.exit(1);
} finally {
  if (browser) await browser.disconnect();
}

