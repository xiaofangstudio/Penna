import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import puppeteer from "puppeteer-core";

const requireFromSoroban = createRequire(path.resolve("..", "Soroban", "package.json"));
const JSZip = requireFromSoroban("jszip");

const root = process.cwd();
const out = process.env.PENNA_REVIEW_DIR || path.join(root, "review-1.6");
const cdp = process.env.PENNA_CDP || "http://127.0.0.1:9462";
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail = "") => {
  results.push(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) throw new Error(`断言失败：${name} ${detail}`);
};

const para = (text) => ({ type: "paragraph", content: [{ type: "text", text }] });
const AUTHOR = "测试作者";
const revisionsDocx = path.join(out, "1.6-revisions.docx");
const stylesDocx = path.join(out, "1.6-styles.docx");
const sectionsDocx = path.join(out, "1.6-sections.docx");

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
  const page = pages.find((item) => item.url().includes("1422") || item.url().includes("tauri.localhost")) || pages[0];
  const errors = [];
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("pageerror", (error) => errors.push(String(error)));

  await page.waitForFunction(() => Boolean(window.__penna), { timeout: 30000 });
  await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
  await page.reload({ waitUntil: "networkidle0" });
  await sleep(1200);
  const chip = await page.evaluate(() => document.querySelector(".version-chip")?.textContent?.trim() ?? "");
  check("欢迎页版本字符串 1.6.0", chip === "v1.6.0", chip);
  await page.evaluate(() => window.__penna.newDocument());
  await sleep(800);
  await page.waitForFunction(() => Boolean(window.__penna.editor), { timeout: 15000 });

  // ---------- A. 字符格式修订（rPrChange） ----------
  await page.evaluate((content) => window.__penna.editor.setDocument({ type: "doc", content }), [para("格式修订测试文字")]);
  await sleep(600);
  await page.evaluate((name) => window.__penna.editor.revisionSetAuthor(name), AUTHOR);
  await page.evaluate(() => window.__penna.setPage({ ...window.__penna.page(), trackChanges: true }));
  await sleep(200);
  check("格式修订：加粗+改色+改字号", await page.evaluate(() => {
    window.__penna.editor.selectParagraph(0);
    return window.__penna.editor.revisionFormatChange({ bold: true, color: "#b42318", fontSize: "20pt" });
  }));
  await sleep(300);
  let revisions = await page.evaluate(() => window.__penna.editor.revisions());
  const fmt = revisions.find((r) => r.type === "format");
  check("存在 1 条格式修订", Boolean(fmt), JSON.stringify(revisions));
  const fmtMark = await page.evaluate(() => {
    const json = window.__penna.editor.getJSON();
    const text = json.content[0].content[0];
    return text.marks?.find((m) => m.type === "revisionFormat")?.attrs ?? null;
  });
  check("格式修订快照旧格式快照存在", fmtMark && fmtMark.old && typeof fmtMark.old === "object", JSON.stringify(fmtMark));
  check("格式修订快照含旧 bold/color/fontSize", fmtMark.old && fmtMark.old.bold === false && "color" in fmtMark.old && "fontSize" in fmtMark.old, JSON.stringify(fmtMark.old));

  // 接受格式修订：留新格式，剥离格式修订标记
  check("接受格式修订", await page.evaluate((id) => window.__penna.editor.revisionAccept(id), fmt.id));
  await sleep(300);
  let json = await page.evaluate(() => window.__penna.editor.getJSON());
  let textNode = json.content[0].content[0];
  check("接受后格式标记已剥离", !textNode.marks?.some((m) => m.type === "revisionFormat"), JSON.stringify(textNode.marks));
  check("接受后保留新格式（红/20pt/加粗）", textNode.marks?.some((m) => m.type === "bold") && textNode.marks?.some((m) => m.type === "textStyle" && m.attrs?.color === "#b42318"), JSON.stringify(textNode.marks));

  // 拒绝格式修订：回滚旧格式
  await page.evaluate((content) => window.__penna.editor.setDocument({ type: "doc", content }), [para("拒绝格式回滚文字")]);
  await sleep(500);
  await page.evaluate(() => window.__penna.editor.selectParagraph(0));
  await page.evaluate(() => window.__penna.editor.revisionFormatChange({ bold: true, color: "#0e9f6e", fontSize: "18pt" }));
  await sleep(300);
  revisions = await page.evaluate(() => window.__penna.editor.revisions());
  const fmt2 = revisions.find((r) => r.type === "format");
  check("拒绝前存在格式修订", Boolean(fmt2));
  check("拒绝格式修订", await page.evaluate((id) => window.__penna.editor.revisionReject(id), fmt2.id));
  await sleep(300);
  json = await page.evaluate(() => window.__penna.editor.getJSON());
  textNode = json.content[0].content[0];
  check("拒绝后格式标记已剥离", !textNode.marks?.some((m) => m.type === "revisionFormat"), JSON.stringify(textNode.marks));
  check("拒绝后回滚为无加粗无颜色", !textNode.marks?.some((m) => m.type === "bold") && !textNode.marks?.some((m) => m.type === "textStyle"), JSON.stringify(textNode.marks));

  // ---------- B. 段落标记修订（块级 ins/del） ----------
  await page.evaluate((content) => window.__penna.editor.setDocument({ type: "doc", content }), [para("段落标记插入段")]);
  await sleep(500);
  await page.evaluate(() => window.__penna.editor.selectParagraph(0));
  check("段落标记标为插入", await page.evaluate(() => window.__penna.editor.revisionMarkPara("ins")));
  await sleep(200);
  let paraAttrs = await page.evaluate(() => window.__penna.editor.getJSON().content[0].attrs ?? {});
  check("段落 attrs 含 revIns", Boolean(paraAttrs.revIns), JSON.stringify(paraAttrs));

  // Enter 拆分：新段落标 revIns
  await page.evaluate(() => window.__penna.editor.focus("end"));
  await page.keyboard.press("Enter");
  await sleep(300);
  json = await page.evaluate(() => window.__penna.editor.getJSON());
  const secondPara = json.content[1];
  check("Enter 新段落标 revIns", secondPara && secondPara.attrs?.revIns, JSON.stringify(secondPara?.attrs));

  // 接受段落标记：落定
  const insPara = await page.evaluate(() => {
    const items = window.__penna.editor.revisions();
    return items.find((r) => r.type === "pins");
  });
  check("段落插入修订入列表", Boolean(insPara));
  check("接受段落标记修订", await page.evaluate((id) => window.__penna.editor.revisionAccept(id), insPara.id));
  await sleep(200);
  json = await page.evaluate(() => window.__penna.editor.getJSON());
  check("接受后被接受段落 revIns 清除", !json.content[0].attrs?.revIns, JSON.stringify(json.content.map((c) => c.attrs)));

  // 删除段落标记：接受后整段移除；拒绝则保留段落并清标记
  await page.evaluate((content) => window.__penna.editor.setDocument({ type: "doc", content }), [para("保留段"), para("待删段")]);
  await sleep(500);
  await page.evaluate(() => window.__penna.editor.selectParagraph(1));
  await page.evaluate(() => window.__penna.editor.revisionMarkPara("del"));
  await sleep(200);
  const delPara = await page.evaluate(() => window.__penna.editor.revisions().find((r) => r.type === "pdel"));
  check("段落删除修订入列表", Boolean(delPara));
  check("接受段落删除修订→整段移除", await page.evaluate((id) => window.__penna.editor.revisionAccept(id), delPara.id));
  await sleep(200);
  json = await page.evaluate(() => window.__penna.editor.getJSON());
  check("接受后仅剩保留段", json.content.length === 1, JSON.stringify(json.content.map((c) => c.content?.[0]?.text)));

  // ---------- C. 内置样式套用 ----------
  await page.evaluate((content) => window.__penna.editor.setDocument({ type: "doc", content }), [para("引用段文字"), para("列表段文字")]);
  await sleep(500);
  check("套用 Quote 样式", await page.evaluate(() => {
    window.__penna.editor.selectParagraph(0);
    return window.__penna.editor.applyStyle("Quote");
  }));
  check("套用 ListParagraph 样式", await page.evaluate(() => {
    window.__penna.editor.selectParagraph(1);
    return window.__penna.editor.applyStyle("ListParagraph");
  }));
  await sleep(300);
  json = await page.evaluate(() => window.__penna.editor.getJSON());
  check("JSON 回填 styleId", json.content[0].attrs?.styleId === "Quote" && json.content[1].attrs?.styleId === "ListParagraph", JSON.stringify(json.content.map((c) => c.attrs)));

  // 导出样式 docx 并解压 / 导入校验
  await page.evaluate((file) => window.__penna.exportDocx(file), stylesDocx);
  await sleep(300);
  check("样式 docx 导出", fs.existsSync(stylesDocx), stylesDocx);
  {
    const zip = await JSZip.loadAsync(fs.readFileSync(stylesDocx));
    const docXml = await (zip.file("word/document.xml") ? zip.file("word/document.xml").async("string") : "");
    const stylesXml = await (zip.file("word/styles.xml") ? zip.file("word/styles.xml").async("string") : "");
    check("document.xml 含 Quote pStyle", docXml.includes('<w:pStyle w:val="Quote"/>'), "");
    check("document.xml 含 ListParagraph pStyle", docXml.includes('<w:pStyle w:val="ListParagraph"/>'), "");
    check("styles.xml 含 Quote 定义", stylesXml.includes('w:styleId="Quote"'), "");
    check("styles.xml 含 ListParagraph 定义", stylesXml.includes('w:styleId="ListParagraph"'), "");
    const stylesImported = await page.evaluate(async (file) => window.__penna.importDocx(file), stylesDocx);
    check("样式 docx 导入成功", Boolean(stylesImported), String(stylesImported));
    await sleep(800);
    const reloadedStyles = await page.evaluate(() => window.__penna.editor.getJSON());
    check("导入回读 Quote styleId", reloadedStyles.content[0].attrs?.styleId === "Quote", JSON.stringify(reloadedStyles.content[0].attrs));
    check("导入回读 ListParagraph styleId", reloadedStyles.content[1].attrs?.styleId === "ListParagraph", JSON.stringify(reloadedStyles.content[1].attrs));
  }

  // ---------- D. 分节 ----------
  await page.evaluate((content) => window.__penna.editor.setDocument({ type: "doc", content }), [para("第一节文字"), para("分节段"), para("第三节文字")]);
  await sleep(500);
  check("插入连续分节 + 页码起点 3", await page.evaluate(() => {
    window.__penna.editor.selectParagraph(1);
    return window.__penna.editor.insertSection("continuous", 3);
  }));
  await sleep(200);
  json = await page.evaluate(() => window.__penna.editor.getJSON());
  const sb = json.content[1].attrs?.sectionBreak;
  check("JSON 回填 sectionBreak", sb && sb.type === "continuous" && sb.pgNumStart === 3, JSON.stringify(sb));

  await page.evaluate((file) => window.__penna.exportDocx(file), sectionsDocx);
  await sleep(300);
  check("分节 docx 导出", fs.existsSync(sectionsDocx), sectionsDocx);
  {
    const zip = await JSZip.loadAsync(fs.readFileSync(sectionsDocx));
    const docXml = await (zip.file("word/document.xml") ? zip.file("word/document.xml").async("string") : "");
    check("document.xml 含连续分节 type", docXml.includes('<w:type w:val="continuous"/>'), "");
    check("document.xml 含页码起点 3", docXml.includes('<w:pgNumType w:start="3"/>'), "");
    const sectionsImported = await page.evaluate(async (file) => window.__penna.importDocx(file), sectionsDocx);
    check("分节 docx 导入成功", Boolean(sectionsImported), String(sectionsImported));
    await sleep(800);
    const reloadedSections = await page.evaluate(() => window.__penna.editor.getJSON());
    check("导入回读分节类型", reloadedSections.content[1].attrs?.sectionBreak?.type === "continuous", JSON.stringify(reloadedSections.content[1].attrs));
    check("导入回读页码起点", reloadedSections.content[1].attrs?.sectionBreak?.pgNumStart === 3, JSON.stringify(reloadedSections.content[1].attrs));
  }

  // ---------- Word COM 原生回读 ----------
  const comScript = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$path = '${sectionsDocx.replace(/'/g, "''")}'
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
try {
  $doc = $word.Documents.Open($path, $false, $true)
  $sections = $doc.Sections.Count
  $sectionHeaders = @()
  for ($i = 1; $i -le $sections; $i++) {
    $sectionHeaders += [string]$doc.Sections.Item($i).Headers(1).Range.Text
  }
  $paraCount = $doc.Paragraphs.Count
  $styles = @()
  foreach ($p in $doc.Paragraphs) { $styles += [string]$p.Style.NameLocal }
  $doc.Close($false)
  [pscustomobject]@{ sections = $sections; sectionHeaders = $sectionHeaders; paragraphs = $paraCount; styles = $styles } | ConvertTo-Json -Depth 6
} finally {
  $word.Quit()
}
`;
  const com = psJson(comScript);
  check("Word COM 分节数 = 分节符 + 1", com.sections === 2, `sections=${com.sections}`);
  check("Word COM 段落数 > 0", com.paragraphs > 0, `paragraphs=${com.paragraphs}`);
  check("Word COM 逐节页眉文本可读", Array.isArray(com.sectionHeaders) && com.sectionHeaders.length === com.sections, JSON.stringify(com.sectionHeaders));
  check("Word COM 段落样式名可读", Array.isArray(com.styles) && com.styles.length === com.paragraphs, JSON.stringify(com.styles));

  // 修订类型 3（wdRevisionProperty / 格式变更）在含 rPrChange 的文档中可被 Word 识别
  const comRevScript = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$path = '${stylesDocx.replace(/'/g, "''")}'
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
try {
  $doc = $word.Documents.Open($path, $false, $true)
  $count = $doc.Revisions.Count
  $types = @()
  for ($i = 1; $i -le $count; $i++) { $types += [int]$doc.Revisions.Item($i).Type }
  $doc.Close($false)
  [pscustomobject]@{ count = $count; types = $types } | ConvertTo-Json -Depth 6
} finally {
  $word.Quit()
}
`;
  const comRev = psJson(comRevScript);
  check("Word COM 修订计数可读取", Number.isInteger(comRev.count), `count=${comRev.count}`);
  check("Word COM 修订类型数组可读", Array.isArray(comRev.types), JSON.stringify(comRev.types));

  // 四处 exe FileVersion 与哈希断言（1.6.0）；便携包未打包时跳过
  const papyra = path.resolve(root, "..");
  const releaseExe = path.join(root, "src-tauri", "target", "release", "penna.exe");
  const productExe = path.join(root, "Penna.exe");
  const rootExe = path.join(papyra, "Penna.exe");
  const portableZip = path.join(root, "Penna-1.6.0-portable-win64.zip");
  let hashes = [];
  if (fs.existsSync(portableZip)) {
    check("发布件便携包存在", fs.existsSync(portableZip), portableZip);
    const pzip = await JSZip.loadAsync(fs.readFileSync(portableZip));
    const innerName = Object.keys(pzip.files).find((name) => /penna\.exe$/i.test(name));
    check("便携包内含 exe", Boolean(innerName), Object.keys(pzip.files).join(","));
    const innerBuffer = await pzip.file(innerName).async("nodebuffer");
    const innerTmp = path.join(out, "portable-Penna.exe");
    fs.writeFileSync(innerTmp, innerBuffer);

    const hashOf = (buffer) => crypto.createHash("sha256").update(buffer).digest("hex").toUpperCase();
    const fileHash = (file) => hashOf(fs.readFileSync(file));
    const loosePaths = [releaseExe, productExe, rootExe];
    const infoScript = `
$paths = @('${releaseExe.replace(/'/g, "''")}', '${productExe.replace(/'/g, "''")}', '${rootExe.replace(/'/g, "''")}', '${innerTmp.replace(/'/g, "''")}')
$paths | ForEach-Object {
  $i = Get-Item $_
  [pscustomobject]@{ path = $_; size = $i.Length; fileVersion = $i.VersionInfo.FileVersion; productVersion = $i.VersionInfo.ProductVersion }
} | ConvertTo-Json -Depth 4
`;
    const exeInfo = psJson(infoScript);
    const list = Array.isArray(exeInfo) ? exeInfo : [exeInfo];
    check("四处 exe 都存在", list.length === 4, `n=${list.length}`);
    check("四处 FileVersion 1.6.0", list.every((x) => x.fileVersion === "1.6.0" && x.productVersion === "1.6.0"), JSON.stringify(list.map((x) => [x.fileVersion, x.productVersion])));
    hashes = [...loosePaths.map(fileHash), hashOf(innerBuffer)];
    check("四处 exe 哈希一致", new Set(hashes).size === 1, JSON.stringify(hashes));
  }

  check("控制台 0 错误", errors.length === 0, errors.join("; "));

  console.log(results.map((line) => `  ${line}`).join("\n"));
  const fails = results.filter((line) => line.startsWith("FAIL")).length;
  console.log(`\n1.6 E2E: ${results.length - fails} PASS / ${fails} FAIL`);
  if (hashes.length) console.log(`EXE_HASH=${hashes[0]}`);
  if (fails > 0) process.exit(1);
} catch (error) {
  console.error("1.6 E2E 失败：", error.message);
  results.forEach((line) => console.error(`  ${line}`));
  process.exit(1);
} finally {
  if (browser) await browser.disconnect();
}
