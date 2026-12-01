import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import puppeteer from "puppeteer-core";

const requireFromSoroban = createRequire(path.resolve("..", "Soroban", "package.json"));
const JSZip = requireFromSoroban("jszip");

const root = process.cwd();
const out = process.env.PENNA_REVIEW_DIR || path.join(root, "review-1.5");
const cdp = process.env.PENNA_CDP || "http://127.0.0.1:9462";
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail = "") => {
  results.push(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) throw new Error(`断言失败：${name} ${detail}`);
};

const para = (text) => ({ type: "paragraph", content: [{ type: "text", text }] });
const baseline = [
  para("基线甲 保留文本一"),
  para("待删除段落一"),
  para("基线乙 保留文本二"),
  para("待删除段落二"),
];
const INS1 = "插入段一 新增文字";
const INS2 = "插入段二 新增文字";
const DEL1 = "待删除段落一";
const DEL2 = "待删除段落二";
const AUTHOR = "测试作者";

const revisionsDocx = path.join(out, "1.5-revisions.docx");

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
  const chip = await page.evaluate(() => document.querySelector(".version-chip")?.textContent?.trim() ?? "");
  check("欢迎页版本字符串 1.5.0", chip === "v1.5.0", chip);
  await page.evaluate(() => window.__penna.newDocument());
  await sleep(800);
  await page.waitForFunction(() => Boolean(window.__penna.editor), { timeout: 15000 });

  await page.evaluate((content) => window.__penna.editor.setDocument({ type: "doc", content }), baseline);
  await sleep(1000);
  await page.evaluate((name) => window.__penna.editor.revisionSetAuthor(name), AUTHOR);
  await page.evaluate(() => {
    const current = window.__penna.page();
    window.__penna.setPage({ ...current, trackChanges: true });
  });
  await sleep(300);

  // 删除两段（选中整段后标记为删除修订，文字保留为删除线）
  check("选中段落一删除修订", await page.evaluate(() => {
    window.__penna.editor.selectParagraph(1);
    return window.__penna.editor.revisionMarkDel();
  }));
  check("选中段落三删除修订", await page.evaluate(() => {
    window.__penna.editor.selectParagraph(3);
    return window.__penna.editor.revisionMarkDel();
  }));
  // 插入两段（带插入修订的段落）
  check("插入修订段一", await page.evaluate((t) => window.__penna.editor.revisionTrackInsert(t), INS1));
  check("插入修订段二", await page.evaluate((t) => window.__penna.editor.revisionTrackInsert(t), INS2));
  await sleep(500);

  // 修订列表：条数 / 类型 / 作者 / 时间 / 摘要
  let revisions = await page.evaluate(() => window.__penna.editor.revisions());
  check("修订总条数 4", revisions.length === 4, `n=${revisions.length}`);
  const ins = revisions.filter((r) => r.type === "ins");
  const del = revisions.filter((r) => r.type === "del");
  check("插入修订 2 条", ins.length === 2, `ins=${ins.length}`);
  check("删除修订 2 条", del.length === 2, `del=${del.length}`);
  check("修订作者一致", revisions.every((r) => r.author === AUTHOR), JSON.stringify(revisions.map((r) => r.author)));
  check("修订时间戳非空且 ISO", revisions.every((r) => /^\d{4}-\d{2}-\d{2}T/.test(r.date)), JSON.stringify(revisions.map((r) => r.date)));
  check("修订摘要文本", ins.some((r) => r.text === INS1) && ins.some((r) => r.text === INS2) && del.some((r) => r.text === DEL1) && del.some((r) => r.text === DEL2), JSON.stringify(revisions.map((r) => r.text)));

  const summary = await page.evaluate(() => window.__penna.editor.revisionSummary());
  check("修订摘要计数", summary.insertions === 2 && summary.deletions === 2 && summary.total === 4 && summary.authors.includes(AUTHOR), JSON.stringify(summary));

  // 逐条跳转
  const jumpTarget = ins[0].id;
  check("跳转到指定修订", await page.evaluate((id) => window.__penna.editor.revisionJump(id), jumpTarget));
  await sleep(300);

  // 接受当前：接受一条插入 → 转为正文，ins 减一
  const acceptIns = ins[0];
  check("接受当前插入修订", await page.evaluate((id) => window.__penna.editor.revisionAccept(id), acceptIns.id));
  await sleep(300);
  revisions = await page.evaluate(() => window.__penna.editor.revisions());
  check("接受后 ins 减一", revisions.filter((r) => r.type === "ins").length === 1, `n=${revisions.length}`);
  let text = await page.evaluate(() => window.__penna.editor.getText());
  check("接受插入后文字保留", text.includes(INS1), text);

  // 拒绝当前：拒绝一条删除 → 恢复原文，del 减一
  const rejectDel = del[0];
  check("拒绝当前删除修订", await page.evaluate((id) => window.__penna.editor.revisionReject(id), rejectDel.id));
  await sleep(300);
  revisions = await page.evaluate(() => window.__penna.editor.revisions());
  check("拒绝后 del 减一", revisions.filter((r) => r.type === "del").length === 1, `n=${revisions.length}`);
  text = await page.evaluate(() => window.__penna.editor.getText());
  check("拒绝删除后原文恢复", text.includes(DEL1), text);

  // 接受全部：剩余插入转正文，剩余删除移除
  check("接受全部修订", await page.evaluate(() => window.__penna.editor.revisionAcceptAll()));
  await sleep(300);
  revisions = await page.evaluate(() => window.__penna.editor.revisions());
  check("接受全部后无残留修订", revisions.length === 0, `n=${revisions.length}`);
  text = await page.evaluate(() => window.__penna.editor.getText());
  check("接受全部正文含保留与插入", text.includes("基线甲 保留文本一") && text.includes("基线乙 保留文本二") && text.includes(DEL1) && text.includes(INS1) && text.includes(INS2), text);
  check("接受全部正文不含被删段二", !text.includes(DEL2), text);

  // 拒绝全部：重建一版，拒绝后插入移除、删除恢复
  await page.evaluate((content) => window.__penna.editor.setDocument({ type: "doc", content }), baseline);
  await sleep(800);
  await page.evaluate(([ins1, ins2]) => {
    window.__penna.editor.selectParagraph(1);
    window.__penna.editor.revisionMarkDel();
    window.__penna.editor.selectParagraph(3);
    window.__penna.editor.revisionMarkDel();
    window.__penna.editor.revisionTrackInsert(ins1);
    window.__penna.editor.revisionTrackInsert(ins2);
  }, [INS1, INS2]);
  await sleep(400);
  let beforeReject = await page.evaluate(() => window.__penna.editor.revisions());
  check("拒绝全部前 4 条", beforeReject.length === 4, `n=${beforeReject.length}`);
  check("拒绝全部修订", await page.evaluate(() => window.__penna.editor.revisionRejectAll()));
  await sleep(300);
  revisions = await page.evaluate(() => window.__penna.editor.revisions());
  check("拒绝全部后无残留修订", revisions.length === 0, `n=${revisions.length}`);
  text = await page.evaluate(() => window.__penna.editor.getText());
  check("拒绝全部删除恢复原文", text.includes(DEL1) && text.includes(DEL2), text);
  check("拒绝全部插入被移除", !text.includes(INS1) && !text.includes(INS2), text);

  // 关闭修订后正常编辑不产生修订
  await page.evaluate(() => {
    const current = window.__penna.page();
    window.__penna.setPage({ ...current, trackChanges: false });
  });
  await sleep(200);
  await page.evaluate((t) => window.__penna.editor.setText(t), "关闭修订后的普通正文，不应产生任何修订标记。");
  await sleep(400);
  revisions = await page.evaluate(() => window.__penna.editor.revisions());
  check("关闭修订后普通编辑无修订", revisions.length === 0, `n=${revisions.length}`);

  // 真实键盘：键入产生插入修订（连续字符合并为同一条）
  await page.evaluate(() => window.__penna.newDocument());
  await sleep(500);
  await page.evaluate((name) => window.__penna.editor.revisionSetAuthor(name), AUTHOR);
  await page.evaluate(() => window.__penna.setPage({ ...window.__penna.page(), trackChanges: true }));
  await sleep(200);
  await page.evaluate(() => window.__penna.editor.focus("end"));
  await page.keyboard.type("测试字");
  await sleep(300);
  revisions = await page.evaluate(() => window.__penna.editor.revisions());
  const kbIns = revisions.filter((r) => r.type === "ins");
  check("键盘键入产生 1 条插入修订", kbIns.length === 1 && kbIns[0].text === "测试字", JSON.stringify(revisions));

  // 真实键盘：退格把原文转为删除修订，原文仍在
  await page.evaluate((t) => window.__penna.editor.setText(t), "原始文字");
  await sleep(300);
  await page.evaluate(() => window.__penna.editor.focus("end"));
  await page.keyboard.press("Backspace");
  await sleep(300);
  revisions = await page.evaluate(() => window.__penna.editor.revisions());
  const kbDel = revisions.filter((r) => r.type === "del");
  text = await page.evaluate(() => window.__penna.editor.getText());
  check("退格产生 1 条删除修订", kbDel.length === 1 && kbDel[0].text === "字", JSON.stringify(revisions));
  check("删除修订原文仍在", text.includes("原始文字"), text);

  // 关闭修订后真实键盘键入不新增修订
  await page.evaluate(() => window.__penna.setPage({ ...window.__penna.page(), trackChanges: false }));
  await sleep(200);
  await page.evaluate(() => window.__penna.editor.focus("end"));
  const kbOffBefore = revisions.length;
  await page.keyboard.type("abc");
  await sleep(300);
  revisions = await page.evaluate(() => window.__penna.editor.revisions());
  check("关闭修订后键盘键入不新增修订", revisions.length === kbOffBefore, `n=${revisions.length}`);

  // 新建一版干净的 2 插入 + 2 删除，用于 docx 落盘 / 回读 / Word COM
  await page.evaluate((content) => window.__penna.editor.setDocument({ type: "doc", content }), baseline);
  await sleep(800);
  await page.evaluate((name) => window.__penna.editor.revisionSetAuthor(name), AUTHOR);
  await page.evaluate(([ins1, ins2]) => {
    const current = window.__penna.page();
    window.__penna.setPage({ ...current, trackChanges: true });
    window.__penna.editor.selectParagraph(1);
    window.__penna.editor.revisionMarkDel();
    window.__penna.editor.selectParagraph(3);
    window.__penna.editor.revisionMarkDel();
    window.__penna.editor.revisionTrackInsert(ins1);
    window.__penna.editor.revisionTrackInsert(ins2);
  }, [INS1, INS2]);
  await sleep(500);
  const exported = await page.evaluate(async (file) => window.__penna.exportDocx(file), revisionsDocx);
  check("导出修订 docx", Boolean(exported), String(exported));
  await sleep(400);

  let zip = await JSZip.loadAsync(fs.readFileSync(revisionsDocx));
  const docXml = await (zip.file("word/document.xml") ? zip.file("word/document.xml").async("string") : "");
  check("document.xml 含 w:ins", (docXml.match(/<w:ins\b/g) ?? []).length === 2, `ins=${(docXml.match(/<w:ins\b/g) ?? []).length}`);
  check("document.xml 含 w:del", (docXml.match(/<w:del\b/g) ?? []).length === 2, `del=${(docXml.match(/<w:del\b/g) ?? []).length}`);
  check("w:ins 带作者", (docXml.match(/w:author="测试作者"/g) ?? []).length >= 2, `authors=${(docXml.match(/w:author="测试作者"/g) ?? []).length}`);
  check("w:ins/w:del 带 id", (docXml.match(/w:id="/g) ?? []).length >= 4, `ids=${(docXml.match(/w:id="/g) ?? []).length}`);
  check("w:ins/w:del 带 ISO date", (docXml.match(/w:date="\d{4}-\d{2}-\d{2}T/g) ?? []).length >= 4, `dates=${(docXml.match(/w:date="\d{4}-\d{2}-\d{2}T/g) ?? []).length}`);
  check("删除修订写 w:delText", docXml.includes("<w:delText"), "");
  const insTag = /<w:ins[^>]*>[\s\S]*?<w:t[^>]*>插入段一/.test(docXml);
  check("插入修订内含 w:r/w:t", insTag, "");

  // 再导入恢复修订
  const imported = await page.evaluate(async (file) => window.__penna.importDocx(file), revisionsDocx);
  check("导入修订 docx 成功", Boolean(imported), String(imported));
  await sleep(1000);
  const restored = await page.evaluate(() => window.__penna.editor.revisions());
  check("导入后修订恢复 4 条", restored.length === 4, `n=${restored.length}`);
  check("导入后作者恢复", restored.every((r) => r.author === AUTHOR), JSON.stringify(restored.map((r) => r.author)));
  check("导入后类型恢复", restored.filter((r) => r.type === "ins").length === 2 && restored.filter((r) => r.type === "del").length === 2, JSON.stringify(restored.map((r) => r.type)));

  // Word COM 原生回读：计数 / 类型 / 作者 / 日期 → AcceptAll 后正文比对
  const comScript = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$path = '${revisionsDocx.replace(/'/g, "''")}'
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
try {
  $doc = $word.Documents.Open($path, $false, $true)
  $count = $doc.Revisions.Count
  $revs = @()
  for ($i = 1; $i -le $count; $i++) {
    $r = $doc.Revisions.Item($i)
    $revs += [pscustomobject]@{ type = [int]$r.Type; author = [string]$r.Author; date = $r.Date.ToString('o') }
  }
  $doc.AcceptAllRevisions()
  $after = $doc.Content.Text
  $doc.Close($false)
  [pscustomobject]@{ count = $count; revs = $revs; after = $after } | ConvertTo-Json -Depth 6
} finally {
  $word.Quit()
}
`;
  const com = psJson(comScript);
  check("Word COM 修订计数 4", com.count === 4, `count=${com.count}`);
  const types = com.revs.map((r) => r.type).sort((a, b) => a - b);
  check("Word COM 类型 插入1/删除2", JSON.stringify(types) === JSON.stringify([1, 1, 2, 2]), JSON.stringify(types));
  check("Word COM 作者回读", com.revs.every((r) => r.author === AUTHOR), JSON.stringify(com.revs.map((r) => r.author)));
  check("Word COM 日期非空", com.revs.every((r) => /^\d{4}-\d{2}-\d{2}/.test(r.date)), JSON.stringify(com.revs.map((r) => r.date)));
  check("AcceptAll 正文含保留与插入", com.after.includes("基线甲 保留文本一") && com.after.includes("基线乙 保留文本二") && com.after.includes(INS1) && com.after.includes(INS2), com.after.slice(0, 120));
  check("AcceptAll 正文不含两条被删段", !com.after.includes(DEL1) && !com.after.includes(DEL2), com.after.slice(0, 120));

  // 四处 exe FileVersion 与哈希断言
  const papyra = path.resolve(root, "..");
  const releaseExe = path.join(root, "src-tauri", "target", "release", "penna.exe");
  const productExe = path.join(root, "Penna.exe");
  const rootExe = path.join(papyra, "Penna.exe");
  const portableZip = path.join(root, "Penna-1.5.0-portable-win64.zip");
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
  check("四处 FileVersion 1.5.0", list.every((x) => x.fileVersion === "1.5.0" && x.productVersion === "1.5.0"), JSON.stringify(list.map((x) => [x.fileVersion, x.productVersion])));
  const hashes = [...loosePaths.map(fileHash), hashOf(innerBuffer)];
  check("四处 exe 哈希一致", new Set(hashes).size === 1, JSON.stringify(hashes));

  check("控制台 0 错误", errors.length === 0, errors.join("; "));

  console.log(results.map((line) => `  ${line}`).join("\n"));
  const fails = results.filter((line) => line.startsWith("FAIL")).length;
  console.log(`\n1.5 E2E: ${results.length - fails} PASS / ${fails} FAIL`);
  console.log(`EXE_HASH=${hashes[0]}`);
  if (fails > 0) process.exit(1);
} catch (error) {
  console.error("1.5 E2E 失败：", error.message);
  results.forEach((line) => console.error(`  ${line}`));
  process.exit(1);
} finally {
  if (browser) await browser.disconnect();
}
