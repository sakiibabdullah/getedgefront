// Draws the default share image (Open Graph and Twitter, 1200×630) from the brand name, the mark
// in src/app/icon.svg and the site's own fonts. Run after a rename or a new logo:
//   node scripts/og-image.mjs
import { readFileSync, writeFileSync } from "node:fs";

import { chromium } from "@playwright/test";

import { BRAND_NAME } from "../src/lib/brand.ts";

const app = new URL("../src/app/", import.meta.url);
const b64 = (f) => readFileSync(new URL(f, app)).toString("base64");
const font = (family, file) =>
  `@font-face{font-family:"${family}";src:url(data:font/woff2;base64,${b64(`fonts/${file}`)}) format("woff2");font-weight:400 700}`;
const html = `<!doctype html><style>
${font("SG", "space-grotesk-latin-var.woff2")}${font("Inter", "inter-latin-var.woff2")}
body{margin:0;width:1200px;height:630px;background:#f4f5f2;display:flex;align-items:center;gap:48px;padding-left:99px;box-sizing:border-box}
img{width:168px;height:168px}h1{margin:0;font:700 104px/1.1 SG;letter-spacing:-.02em;color:#101a1c}
p{margin:14px 0 0;font:400 34px/1.3 Inter;color:#4a5552}</style>
<img src="data:image/svg+xml;base64,${b64("icon.svg")}"><div><h1>${BRAND_NAME}</h1><p>Observed weather at the U.S. settlement stations</p></div>`;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html);
await page.evaluate(() => document.fonts.ready);
const png = await page.screenshot();
await browser.close();
for (const f of ["opengraph-image.png", "twitter-image.png"]) writeFileSync(new URL(f, app), png);
console.log(`share images drawn for ${BRAND_NAME} (${png.length} bytes)`);
