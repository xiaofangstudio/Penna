import puppeteer from "puppeteer-core";
import path from "node:path";

const out = path.resolve("review-features");
const browser = await puppeteer.launch({
  executablePath: "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  headless: "new",
  args: ["--no-sandbox", "--disable-gpu", "--hide-scrollbars"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
await page.goto("http://127.0.0.1:1422/", { waitUntil: "networkidle0" });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: "networkidle0" });
await page.waitForSelector('[data-phase="welcome"]', { timeout: 10000 });
await page.click(".welcome-hero .btn-primary");
await page.waitForSelector('[data-phase="editor"]', { timeout: 10000 });
await page.evaluate(() => {
  const editor = document.querySelector(".penna-prose");
  if (editor) {
    editor.innerHTML = `<h1>像 Word 一样干活</h1><p>功能区的页签不是装饰：每一条命令都要落到真实的文档模型上。</p>`;
  }
});
await new Promise((r) => setTimeout(r, 500));
await page.screenshot({ path: path.join(out, "penna-1.2-home.png") });
const tabs = await page.evaluate(() => [...document.querySelectorAll(".doc-tabs button")].map((node) => node.textContent?.trim()));
console.log("tabs", tabs.join(" / "), "header", await page.evaluate(() => Math.round(document.querySelector(".doc-header")?.getBoundingClientRect().height || 0)));
console.log("width", await page.evaluate(() => [document.body.scrollWidth, window.innerWidth]));
for (const tab of tabs) {
  await page.evaluate((name) => {
    const button = [...document.querySelectorAll(".doc-tabs button")].find((node) => node.textContent?.trim() === name);
    button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  }, tab);
  await new Promise((r) => setTimeout(r, 260));
  console.log(tab, "groups", await page.evaluate(() => document.querySelectorAll(".doc-ribbon .rb-group").length), "scroll", await page.evaluate(() => (document.querySelector(".doc-ribbon")?.scrollWidth || 0) + "/" + (document.querySelector(".doc-ribbon")?.clientWidth || 0)));
  await page.screenshot({ path: path.join(out, `penna-1.2-${tab}.png`) });
}
await page.setViewport({ width: 900, height: 760, deviceScaleFactor: 1 });
await page.evaluate(() => {
  const button = [...document.querySelectorAll(".doc-tabs button")].find((node) => node.textContent?.trim() === "开始");
  button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 500));
console.log("900 width", await page.evaluate(() => [document.body.scrollWidth, window.innerWidth]), "header", await page.evaluate(() => Math.round(document.querySelector(".doc-header")?.getBoundingClientRect().height || 0)));
await page.screenshot({ path: path.join(out, "penna-1.2-900.png") });
await browser.close();
