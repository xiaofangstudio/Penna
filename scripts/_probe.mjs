import puppeteer from "puppeteer-core";
const b = await puppeteer.connect({browserURL:"http://127.0.0.1:9462", defaultViewport:null});
const p = (await b.pages()).find(x=>x.url().includes("tauri")) || (await b.pages())[0];
const info = await p.evaluate(()=>({keys:Object.keys(window.__penna), edKeys: window.__penna.editor ? Object.keys(window.__penna.editor) : null}));
console.log(JSON.stringify(info));
await b.disconnect();
