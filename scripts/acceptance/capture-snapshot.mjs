#!/usr/bin/env node
// Captures a sanitized, minimal snapshot of a live product page so selector
// changes can be turned into a fixture test.
//
//   node scripts/acceptance/capture-snapshot.mjs shopee https://shopee.tw/product/1/2 [--headed]
//
// The output goes to tests/fixtures/retailers/<retailer>.captured.html. It keeps
// only the product surface, strips scripts, styles, images, form values, links'
// query strings and every attribute outside an allowlist. Review the file before
// committing: remove anything personal (names, addresses, order numbers) and
// trim it to the elements a test needs. Never commit a full production page.
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { argv, exit } from "node:process";

const [retailer, url] = argv.slice(2).filter((arg) => !arg.startsWith("--"));
const headed = argv.includes("--headed");
const SURFACES = {
  temu: "#main_scale .baseContent, #rightContent",
  shopee: "section.card, .product-briefing, main",
  momo: "main",
  pchome: '[data-regression="prod_info"], main',
  amazon: "#dp, #ppd, main",
  ebay: "#mainContent, main",
};
if (!retailer || !url || !SURFACES[retailer]) {
  console.error(`Usage: capture-snapshot.mjs <${Object.keys(SURFACES).join("|")}> <product URL> [--headed]`);
  exit(2);
}

const { chromium } = await import("playwright");
const browser = await chromium.launch({ headless: !headed });
const page = await browser.newPage({ locale: "zh-TW" });
await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
if (headed) {
  console.log("Finish any login or verification in the window, then press Enter here.");
  await new Promise((resolveInput) => process.stdin.once("data", resolveInput));
} else {
  await page.waitForTimeout(5_000);
}

const html = await page.evaluate((selector) => {
  const KEEP = /^(?:id|class|role|type|hidden|itemprop|href|alt|aria-[\w-]+|data-testid|data-regression|data-sku-id|data-variant-id)$/;
  const DROP = "script, style, link, meta, noscript, iframe, svg, canvas, video, picture source, template";
  const root = document.querySelector(selector);
  if (!root) return null;
  const clone = root.cloneNode(true);
  clone.querySelectorAll(DROP).forEach((node) => node.remove());
  for (const element of [clone, ...clone.querySelectorAll("*")]) {
    for (const { name } of [...element.attributes]) if (!KEEP.test(name)) element.removeAttribute(name);
    if (element.hasAttribute("href")) {
      try {
        const link = new URL(element.getAttribute("href"), location.href);
        element.setAttribute("href", link.origin + link.pathname);
      } catch {
        element.removeAttribute("href");
      }
    }
    if (element.tagName === "IMG") element.setAttribute("src", "data:image/gif;base64,R0lGODlhAQABAAAAACw=");
    if (element.tagName === "INPUT" && !["submit", "button", "radio", "checkbox"].includes(element.getAttribute("type") ?? "")) element.removeAttribute("value");
    if (element.tagName === "TEXTAREA") element.textContent = "";
  }
  return clone.outerHTML.replace(/\s{2,}/g, " ");
}, SURFACES[retailer]);
await browser.close();

if (!html) {
  console.error(`No product surface (${SURFACES[retailer]}) found. The page may be blocked by a login or verification step; retry with --headed.`);
  exit(1);
}
const out = resolve(join(import.meta.dirname, "../../tests/fixtures/retailers", `${retailer}.captured.html`));
writeFileSync(out, `<!doctype html>\n<!-- Captured ${new Date().toISOString().slice(0, 10)} from ${new URL(url).origin}${new URL(url).pathname}. Sanitized; review before committing. -->\n<html><head><meta charset="utf-8"></head><body>${html}</body></html>\n`);
console.log(`Wrote ${out} (${html.length.toLocaleString()} characters). Review it, trim it, then copy what the test needs into ${retailer}.html and cases.json.`);
