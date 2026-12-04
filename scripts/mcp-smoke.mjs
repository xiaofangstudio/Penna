import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const exe = process.env.PENNA_EXE || path.join(root, "src-tauri", "target", "debug", "penna.exe");
const review = process.env.PENNA_REVIEW_DIR || path.join(root, "review-m0");
const sample = process.env.PENNA_SAMPLE || path.join(root, "review-0.5.0", "regression", "M1-E2E.penna");
assert.ok(fs.existsSync(exe), `缺少 ${exe}`);
assert.ok(fs.existsSync(sample), `缺少 ${sample}，先跑 e2e-m0.mjs`);
fs.mkdirSync(review, { recursive: true });

const child = spawn(exe, ["--mcp"], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
const responses = new Map();
const waiters = new Map();
const stderr = [];
readline.createInterface({ input: child.stdout }).on("line", (line) => {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    console.error("非 JSON 行：", line);
    return;
  }
  responses.set(message.id, message);
  const resolve = waiters.get(message.id);
  if (resolve) {
    waiters.delete(message.id);
    resolve(message);
  }
});
readline.createInterface({ input: child.stderr }).on("line", (line) => stderr.push(line));

let sequence = 0;
const rpc = (method, params) =>
  new Promise((resolve, reject) => {
    sequence += 1;
    const id = `req-${sequence}`;
    const timer = setTimeout(() => reject(new Error(`MCP 响应超时：${method}`)), 15000);
    waiters.set(id, (message) => {
      clearTimeout(timer);
      resolve(message);
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  });

const lines = [];
const log = (line) => {
  lines.push(line);
  console.log(line);
};

const initialized = await rpc("initialize", {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "penna-e2e", version: "0.6.0" },
});
assert.equal(initialized.result?.serverInfo?.name, "penna");
assert.equal(initialized.result?.serverInfo?.version, "1.6.0");
assert.equal(initialized.result?.protocolVersion, "2025-06-18");
assert.equal(initialized.result?.capabilities?.tools?.listChanged, false);
log(`INIT OK · ${initialized.result.serverInfo.title} · ${initialized.result.serverInfo.version}`);

const catalog = await rpc("tools/list", {});
const names = catalog.result.tools.map((tool) => tool.name);
assert.deepEqual(names.sort(), ["penna_comments_list", "penna_docx_export", "penna_docx_import", "penna_info", "penna_outline", "penna_read_text", "penna_revisions_list", "penna_styles_list", "penna_validate_package", "penna_word_count"]);
for (const tool of catalog.result.tools) {
  assert.equal(tool.inputSchema.type, "object");
  assert.ok(tool.inputSchema.required.includes("path"));
}
log(`TOOLS OK · ${names.join(" / ")}`);

const call = async (name, args) => {
  const response = await rpc("tools/call", { name, arguments: args });
  assert.equal(response.result?.isError, false, `${name} 返回错误：${response.result?.content?.[0]?.text}`);
  return JSON.parse(response.result.content[0].text);
};

const expectedTitle = path.basename(sample).replace(/\.(penna|docx|txt)$/, "");
const info = await call("penna_info", { path: sample });
assert.equal(info.title, expectedTitle);
assert.ok(info.words > 1000, `字数异常 ${info.words}`);
assert.ok(info.chars >= info.words);
assert.ok(info.paragraphs >= 27, `段落数异常 ${info.paragraphs}`);
assert.ok(info.headers && typeof info.headers === "object", "info 缺少 headers 摘要");
for (const key of ["header", "headerFirst", "firstHeader", "evenOdd", "evenHeader", "footer", "footerMode"]) {
  assert.ok(key in info.headers, `headers 缺少字段 ${key}`);
}
assert.ok(["both", "page", "none"].includes(info.headers.footerMode), `footerMode 非法 ${info.headers.footerMode}`);
assert.ok(Number.isInteger(info.tocItems) && info.tocItems >= 0, `tocItems 异常 ${info.tocItems}`);
assert.ok(info.revisions && Number.isInteger(info.revisions.insertions) && Number.isInteger(info.revisions.deletions) && Array.isArray(info.revisions.authors) && Number.isInteger(info.revisions.total), `revisions 摘要异常 ${JSON.stringify(info.revisions)}`);
assert.ok(Array.isArray(info.styles) && info.styles.every((s) => typeof s.id === "string" && typeof s.name === "string" && Number.isInteger(s.paragraphs)), `styles 摘要异常 ${JSON.stringify(info.styles)}`);
assert.ok(Number.isInteger(info.sections) && info.sections >= 1, `sections 摘要异常 ${info.sections}`);
log(`penna_info OK · ${info.title} · ${info.words} 字 / ${info.chars} 字符 / ${info.paragraphs} 段 · 页眉页脚规则已返回 · 目录条目 ${info.tocItems} · 修订 ${info.revisions.total}（插入 ${info.revisions.insertions} / 删除 ${info.revisions.deletions}）· 样式 ${info.styles.length} · 节 ${info.sections}`);

const outline = await call("penna_outline", { path: sample });
assert.ok(outline.count >= 2, `大纲节点数异常 ${outline.count}`);
assert.ok(outline.items.every((item) => typeof item.ordinal === "number" && item.level >= 1 && item.level <= 6 && typeof item.text === "string"));
log(`penna_outline OK · ${outline.count} 个标题 · ${outline.items.map((i) => `H${i.level} ${i.text}`).join(" / ")}`);

const revisions = await call("penna_revisions_list", { path: sample });
assert.ok(Number.isInteger(revisions.count) && Array.isArray(revisions.items), "revisions_list 返回结构异常");
for (const item of revisions.items) {
  assert.ok(["ins", "del"].includes(item.type), `修订类型非法 ${item.type}`);
  assert.ok(typeof item.id === "string" && typeof item.author === "string" && typeof item.date === "string" && typeof item.text === "string");
}
log(`penna_revisions_list OK · ${revisions.count} 条修订`);

const stylesList = await call("penna_styles_list", { path: sample });
assert.ok(Number.isInteger(stylesList.count) && Array.isArray(stylesList.styles), "styles_list 返回结构异常");
for (const s of stylesList.styles) {
  assert.ok(typeof s.id === "string" && typeof s.name === "string" && Number.isInteger(s.paragraphs));
}
log(`penna_styles_list OK · ${stylesList.count} 个样式`);

const text = await call("penna_read_text", { path: sample });
assert.ok(text.text.startsWith("M1 能写"));
assert.ok(text.text.includes("富文本、表格与图片"));
assert.equal(text.truncated, false);
assert.ok(text.totalChars > 1300);
log(`penna_read_text OK · ${text.totalChars} 字符 · 完整读取`);

const clipped = await call("penna_read_text", { path: sample, limit: 200 });
assert.equal(clipped.text.length <= 200, true);
assert.equal(clipped.truncated, true);
assert.ok(clipped.totalChars > 1300);
log("penna_read_text LIMIT OK · 200 字符截断 · truncated=true");

const count = await call("penna_word_count", { path: sample });
assert.equal(count.words, info.words);
assert.equal(count.chars, info.chars);
log(`penna_word_count OK · ${count.words} 字 / ${count.chars} 字符`);

const validation = await call("penna_validate_package", { path: sample });
assert.equal(validation.ok, true);
assert.deepEqual(validation.issues, []);
log(`penna_validate_package OK · ${validation.title} · issues=0`);

const commentsSample = process.env.PENNA_COMMENTS || path.join(root, "review-0.5.0", "M4-批注.penna");
if (fs.existsSync(commentsSample)) {
  const comments = await call("penna_comments_list", { path: commentsSample });
  assert.equal(comments.total, 2);
  assert.equal(comments.unresolved, 1);
  assert.equal(comments.replies, 1);
  assert.ok(comments.threads.some((thread) => thread.resolved === true));
  log(`penna_comments_list OK · ${comments.total} 条 · 待处理 ${comments.unresolved} · 回复 ${comments.replies}`);
}

const docxSample = process.env.PENNA_DOCX || path.join(review, "M3-M1-export.docx");
assert.ok(fs.existsSync(docxSample), `缺少 ${docxSample}`);
const imported = await call("penna_docx_import", { path: docxSample });
assert.equal(imported.title, "M3-M1-export");
assert.ok(imported.text.includes("M1 能写"));
assert.ok(imported.document.content.length > 0);
assert.deepEqual(imported.warnings, []);
log(`penna_docx_import OK · ${imported.title} · ${imported.text.length} 字符 · warnings=0`);

const exported = await call("penna_docx_export", { path: sample, output: path.join(review, "mcp-export.docx") });
assert.ok(exported.bytes > 5000);
assert.equal(exported.warnings.length, 4);
assert.ok(fs.existsSync(exported.path));
log(`penna_docx_export OK · ${exported.bytes} B · warnings=${exported.warnings.length}`);

const bad = await rpc("tools/call", { name: "penna_info", arguments: { path: "relative.docx" } });
assert.equal(bad.result?.isError, true);
assert.match(bad.result.content[0].text, /绝对路径/);
log("BAD PATH OK · 相对路径被拒绝");

const unknown = await rpc("tools/call", { name: "penna_unknown", arguments: {} });
assert.equal(unknown.result?.isError, true);
log("UNKNOWN TOOL OK · isError=true");

child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "exit" })}\n`);
await new Promise((resolve) => child.on("exit", resolve));
assert.ok(stderr.some((line) => line.includes("stdio server ready")));
assert.ok(stderr.some((line) => line.includes("bye")));
fs.writeFileSync(path.join(review, "mcp-test.txt"), `${lines.join("\n")}\n`, "utf8");
console.log("\nPENNA MCP CHECKS PASSED");




