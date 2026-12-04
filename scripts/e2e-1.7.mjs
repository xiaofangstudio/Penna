import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import puppeteer from "puppeteer-core";

const requireFromSoroban = createRequire(path.resolve("..", "Soroban", "package.json"));
const JSZip = requireFromSoroban("jszip");

const root = process.cwd();
const out = process.env.PENNA_REVIEW_DIR || path.join(root, "review-1.7");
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
  const page = pages.find((item) => item.url().includes("1422") || item.url().includes("tauri.localhost")) || pages[0];
  const errors = [];
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
  await page.reload({ waitUntil: "networkidle0" });
  await sleep(1200);

  const chip = await page.evaluate(() => document.querySelector(".version-chip")?.textContent?.trim() ?? "");
  check("欢迎页版本字符串 1.7.0", chip === "v1.7.0", chip);

  const clickTab = async (label) => {
    const ok = await page.evaluate((text) => {
      const button = [...document.querySelectorAll(".doc-tabs button")].find((item) => item.textContent?.trim() === text);
      if (!button) return false;
      button.click();
      return true;
    }, label);
    await sleep(350);
    return ok;
  };

  await page.evaluate(() => window.__penna.newDocument());
  await sleep(800);
  await page.waitForFunction(() => Boolean(window.__penna.editor), { timeout: 15000 });
  await page.evaluate((content) => window.__penna.editor.setDocument({ type: "doc", content }), [
    para("尊敬的«姓名»，您好："),
    para("感谢您对«公司»的支持，特此通知。"),
  ]);
  await sleep(500);

  // ---------- A. 设计页签：水印 / 页边框 / 页面颜色 / 主题 ----------
  check("存在设计页签", await clickTab("设计"));
  const designLabels = await page.evaluate(() => [...document.querySelectorAll(".rb-group-label")].map((node) => node.textContent?.trim()));
  check("设计页签含水印/页面边框/页面颜色/主题组", ["水印", "页面边框", "页面颜色", "主题"].every((label) => designLabels.includes(label)), JSON.stringify(designLabels));

  await page.evaluate(() => {
    const base = window.__penna.page();
    window.__penna.setPage({
      ...base,
      watermark: "机密",
      watermarkColor: "#b42318",
      watermarkOpacity: 40,
      watermarkTiled: true,
      pageBorder: "double",
      pageBorderWidth: 2,
      pageBorderColor: "#b42318",
      pageColor: "#fff7e6",
      theme: "warm",
    });
  });
  await sleep(500);
  const pageState = await page.evaluate(() => window.__penna.page());
  check("页面设置回填水印", pageState.watermark === "机密" && pageState.watermarkTiled === true, JSON.stringify(pageState));
  check("页面设置回填双线边框与页面颜色", pageState.pageBorder === "double" && pageState.pageColor === "#fff7e6", `${pageState.pageBorder}/${pageState.pageColor}`);

  await page.screenshot({ path: path.join(out, "1.7-design.png") });

  const designDocx = path.join(out, "1.7-design.docx");
  await page.evaluate((file) => window.__penna.exportDocx(file), designDocx);
  await sleep(400);
  check("设计 docx 导出", fs.existsSync(designDocx), designDocx);
  {
    const zip = await JSZip.loadAsync(fs.readFileSync(designDocx));
    const docXml = await zip.file("word/document.xml").async("string");
    const headerName = Object.keys(zip.files).find((name) => /^word\/header\d*\.xml$/.test(name));
    const headerXml = headerName ? await zip.file(headerName).async("string") : "";
    check("document.xml 含页面背景 w:background", docXml.includes("<w:background") && docXml.includes("FFF7E6"), docXml.match(/<w:background[^>]*>/)?.[0] ?? "");
    check("document.xml 含双线页面边框", docXml.includes("<w:pgBorders") && docXml.includes('w:val="double"'), docXml.match(/<w:pgBorders[\s\S]{0,220}/)?.[0] ?? "");
    check("页眉含 VML 水印文本", headerXml.includes("v:textpath") && headerXml.includes("机密"), headerName ?? "无 header");
    check("水印带颜色与透明度", headerXml.toLowerCase().includes("b42318") && headerXml.includes("opacity"), headerXml.toLowerCase().includes("b42318") ? "ok" : "no color");
    const headerNamed = zip.file("[Content_Types].xml") ? await zip.file("[Content_Types].xml").async("string") : "";
    check("Content_Types 注册 header", headerName ? headerNamed.includes("header") : true, "");
  }

  // ---------- B. 邮件页签：CSV 收件人 / 合并域 / 批量 docx ----------
  check("存在邮件页签", await clickTab("邮件"));
  const mailOpen = await page.evaluate(() => {
    const button = [...document.querySelectorAll(".doc-ribbon button")].find((item) => item.textContent?.includes("选择收件人"));
    if (!button) return false;
    button.click();
    return true;
  });
  check("打开发件人面板", mailOpen);
  await sleep(500);

  const mergeDir = path.join(out, "merge");
  fs.rmSync(mergeDir, { recursive: true, force: true });
  fs.mkdirSync(mergeDir, { recursive: true });
  const csvPath = path.join(out, "1.7-recipients.csv");
  fs.writeFileSync(csvPath, "\uFEFF姓名,公司,职务\r\n张三,星河科技,产品经理\r\n李四,\"云海, 数据\",工程师\r\n", "utf8");

  const fileInput = await page.$(".mail-panel input[type=file]");
  check("邮件面板有 CSV 文件输入", Boolean(fileInput));
  await fileInput.uploadFile(csvPath);
  await sleep(600);
  const fieldButtons = await page.evaluate(() => [...document.querySelectorAll(".mail-fields button")].map((node) => node.textContent?.trim()));
  check("解析出姓名/公司/职务三个字段", ["«姓名»", "«公司»", "«职务»"].every((label) => fieldButtons.includes(label)), JSON.stringify(fieldButtons));

  const previewText = await page.evaluate(() => document.querySelector(".mail-preview")?.textContent?.trim() ?? "");
  check("预览替换为第一条收件人", previewText.includes("张三") && previewText.includes("星河科技"), previewText);

  await page.evaluate((folder) => {
    const input = document.querySelector(".mail-panel .mail-input");
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(input, folder);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, mergeDir);
  await sleep(200);
  await page.click(".mail-merge-btn");
  for (let i = 0; i < 40; i += 1) {
    await sleep(500);
    const notice = await page.evaluate(() => document.querySelector(".mail-notice")?.textContent?.trim() ?? "");
    if (notice.includes("合并完成")) break;
  }
  const merged = fs.readdirSync(mergeDir).filter((name) => name.endsWith(".docx")).sort();
  check("批量生成 2 份 docx", merged.length === 2, JSON.stringify(merged));
  {
    const zip = await JSZip.loadAsync(fs.readFileSync(path.join(mergeDir, merged[0])));
    const docXml = await zip.file("word/document.xml").async("string");
    check("第一份含张三且无 «姓名» 占位", docXml.includes("张三") && !docXml.includes("«姓名»"), merged[0]);
    const zip2 = await JSZip.loadAsync(fs.readFileSync(path.join(mergeDir, merged[1])));
    const docXml2 = await zip2.file("word/document.xml").async("string");
    check("第二份含引号内逗号公司名", docXml2.includes("李四") && docXml2.includes("云海, 数据"), merged[1]);
  }
  await page.screenshot({ path: path.join(out, "1.7-mail-merge.png") });

  // ---------- C. 五处 exe 版本与哈希 ----------
  const papyra = path.resolve(root, "..");
  const releaseExe = path.join(root, "src-tauri", "target", "release", "penna.exe");
  const productExe = path.join(root, "Penna.exe");
  const rootExe = path.join(papyra, "Penna.exe");
  const setupExe = path.join(root, "src-tauri", "target", "release", "bundle", "nsis", "Penna_1.7.0_x64-setup.exe");
  const infoScript = `
$paths = @('${releaseExe.replace(/'/g, "''")}', '${productExe.replace(/'/g, "''")}', '${rootExe.replace(/'/g, "''")}')
$paths | ForEach-Object {
  $i = Get-Item $_
  [pscustomobject]@{ path = $_; size = $i.Length; fileVersion = $i.VersionInfo.FileVersion; productVersion = $i.VersionInfo.ProductVersion }
} | ConvertTo-Json -Depth 4
`;
  const info = psJson(infoScript);
  const list = Array.isArray(info) ? info : [info];
  check("三处 exe 为 1.7.0", list.every((item) => item.fileVersion === "1.7.0" && item.productVersion === "1.7.0"), JSON.stringify(list.map((item) => item.fileVersion)));
  const hashOf = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex").toUpperCase();
  const hashes = [releaseExe, productExe, rootExe].map(hashOf);
  check("三处 exe 哈希一致", new Set(hashes).size === 1, JSON.stringify(hashes));
  check("安装包存在", fs.existsSync(setupExe), setupExe);

  check("控制台 0 错误", errors.length === 0, errors.join("; "));
  fs.writeFileSync(path.join(out, "1.7-e2e.txt"), results.join("\n"), "utf8");
  console.log(results.map((line) => `  ${line}`).join("\n"));
  const fails = results.filter((line) => line.startsWith("FAIL")).length;
  console.log(`\n1.7 E2E: ${results.length - fails} PASS / ${fails} FAIL`);
  console.log(`EXE_HASH=${hashes[0]}`);
  if (fails) process.exit(1);
} catch (error) {
  console.error("1.7 E2E 失败：", error.message);
  results.forEach((line) => console.error(`  ${line}`));
  fs.writeFileSync(path.join(out, "1.7-e2e.txt"), results.join("\n"), "utf8");
  process.exit(1);
} finally {
  if (browser) await browser.disconnect();
}
