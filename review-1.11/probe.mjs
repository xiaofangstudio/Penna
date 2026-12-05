import puppeteer from "puppeteer-core";
const b = await puppeteer.connect({ browserURL: "http://127.0.0.1:9462", defaultViewport: null });
const p = (await b.pages()).find(x => x.url().includes("tauri.localhost"));
await p.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
const r = await p.evaluate(() => {
  const btn = [...document.querySelectorAll(".doc-ribbon button")].find(b => b.textContent.includes("段落"));
  const before = !!document.querySelector(".para-pop");
  btn && btn.click();
  const pop = document.querySelector(".para-pop");
  return { btnText: btn?.textContent, w: btn?.getBoundingClientRect().width, before, after: !!pop, rect: pop ? pop.getBoundingClientRect().toJSON() : null };
});
console.log(JSON.stringify(r));
await new Promise(r => setTimeout(r, 600));
await p.screenshot({ path: "review-1.11/1.11-parapop-1280.png" });
await b.disconnect();
