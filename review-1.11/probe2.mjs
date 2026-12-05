import puppeteer from "puppeteer-core";
const b = await puppeteer.connect({ browserURL: "http://127.0.0.1:9462", defaultViewport: null });
const p = (await b.pages()).find(x => x.url().includes("tauri.localhost"));
const r = await p.evaluate(() => {
  const btn = [...document.querySelectorAll(".doc-ribbon button")].find(x => x.textContent.includes("段落"));
  const cs = getComputedStyle(btn);
  const chain = []; let el = btn;
  while (el && chain.length < 8) { const s = getComputedStyle(el); chain.push({ c: el.className?.toString().slice(0,40), ov: s.overflow, h: Math.round(el.getBoundingClientRect().height) }); el = el.parentElement; }
  return { text: btn.textContent, w: btn.getBoundingClientRect().width, minW: cs.minWidth, pad: cs.padding, font: cs.fontSize, parent: btn.parentElement.className, chain };
});
console.log(JSON.stringify(r, null, 1));
await b.disconnect();
