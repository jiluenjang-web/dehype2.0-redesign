#!/usr/bin/env node
// Loads the built extension (dist/) into Chromium and runs Neutralize → check →
// Restore on every retailer case, plus a side panel smoke test.
//
//   npm run build
//   npx playwright install chromium            # once
//   npm run acceptance                          # sanitized fixtures, offline
//   npm run acceptance -- --live                # real retailer pages (network)
//   npm run acceptance -- --lang=zh-TW --headed # Traditional Chinese UI, visible window
//
// Fixture mode serves tests/fixtures/retailers/*.html at the real product URLs,
// so a failure means the extension (not the retailer) changed. Live mode opens
// the real pages and reports blocked pages (login, captcha) separately, so a
// retailer redesign shows up as a failed selector instead of a silent break.
// It never clicks purchase controls.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { argv, exit } from "node:process";

const args = new Set(argv.slice(2));
const option = (name, fallback) => argv.slice(2).find((arg) => arg.startsWith(`--${name}=`))?.split("=")[1] ?? fallback;
const live = args.has("--live");
const headed = args.has("--headed");
const lang = option("lang", "en-US");
const only = option("only", "");
const root = resolve(import.meta.dirname, "../..");
const dist = resolve(option("dist", join(root, "dist")));
const fixtureRoot = join(root, "tests/fixtures/retailers");

if (!existsSync(join(dist, "manifest.json"))) {
  console.error(`No built extension at ${dist}. Run \`npm run build\` first.`);
  exit(2);
}

let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {
  console.error("Playwright is not installed. Run `npm install --no-save playwright && npx playwright install chromium`.");
  exit(2);
}

const { cases } = JSON.parse(readFileSync(join(fixtureRoot, "cases.json"), "utf8"));
const liveUrls = JSON.parse(readFileSync(join(import.meta.dirname, "live-urls.json"), "utf8"));
const selected = cases.filter((c) => !only || only.split(",").includes(c.retailer));

const profile = mkdtempSync(join(tmpdir(), "dehype-acceptance-"));
const context = await chromium.launchPersistentContext(profile, {
  // The full Chromium build (not the headless shell) is required for extensions.
  channel: "chromium",
  headless: !headed,
  locale: lang,
  args: [
    `--disable-extensions-except=${dist}`,
    `--load-extension=${dist}`,
    `--lang=${lang}`,
  ],
});

const results = [];
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker", { timeout: 15_000 });
  const extensionId = new URL(worker.url()).host;

  if (!live) {
    const byOrigin = new Map(selected.map((c) => [new URL(c.url).href, c]));
    await context.route(/^https?:\/\//, (route) => {
      const request = route.request();
      const fixture = byOrigin.get(new URL(request.url()).href);
      if (fixture && request.isNavigationRequest()) {
        return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: readFileSync(join(fixtureRoot, fixture.file), "utf8") });
      }
      return route.fulfill({ status: 204, body: "" });
    });
  }

  for (const fixture of selected) {
    const url = live ? liveUrls[fixture.retailer] ?? fixture.url : fixture.url;
    results.push(await runCase(worker, fixture, url));
  }
  results.push(await sidePanelSmoke(extensionId));
} finally {
  await context.close();
  rmSync(profile, { recursive: true, force: true });
}

const width = Math.max(...results.map((r) => r.name.length));
for (const r of results) console.log(`${r.status === "pass" ? "✓" : r.status === "blocked" ? "⚠" : "✗"} ${r.name.padEnd(width)}  ${r.detail}`);
const failed = results.filter((r) => r.status === "fail");
console.log(`\n${results.length - failed.length}/${results.length} passed${live ? " (live)" : " (fixtures)"}, locale ${lang}`);
exit(failed.length ? 1 : 0);

async function runCase(worker, fixture, url) {
  const name = `${fixture.retailer}${live ? " (live)" : ""}`;
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
    if (live) await page.waitForTimeout(4_000);
    const send = (message) => worker.evaluate(async ({ target, message }) => {
      const tabs = await chrome.tabs.query({});
      const tab = tabs.find((candidate) => candidate.url?.split("#")[0] === target.split("#")[0]) ?? tabs.find((candidate) => candidate.active);
      return chrome.tabs.sendMessage(tab.id, message);
    }, { target: page.url(), message });

    const state = await retry(() => send({ type: "DEHYPE_GET_PAGE_STATE" }));
    if (!state?.supportedProduct) {
      return { name, status: live ? "blocked" : "fail", detail: `not recognised as a product page (${page.url().slice(0, 80)})` };
    }
    const before = await visibility(page, [...fixture.hidden, ...fixture.kept]);
    const rebuild = await send({ type: "DEHYPE_REBUILD_CURRENT_PRODUCT" });
    if (rebuild?.type !== "DEHYPE_REBUILD_CURRENT_PRODUCT_RESULT") {
      return { name, status: "fail", detail: `neutralize failed: ${rebuild?.message ?? JSON.stringify(rebuild)?.slice(0, 120)}` };
    }
    await page.waitForTimeout(300);
    const during = await visibility(page, [...fixture.hidden, ...fixture.kept]);
    const problems = [];
    if (!live) {
      for (const selector of fixture.hidden) if (during[selector] !== false) problems.push(`${selector} still visible`);
    }
    for (const selector of fixture.kept) {
      // Temu swaps an original field for a neutral copy; the fact must stay on screen.
      if (before[selector] && during[selector] === false && !(await textStillShown(page, selector))) {
        problems.push(`${selector} was hidden (${await hiddenBy(page, selector)})`);
      }
    }
    await send({ type: "DEHYPE_RESTORE_CURRENT_PRODUCT" });
    await page.waitForTimeout(200);
    const after = await visibility(page, [...fixture.hidden, ...fixture.kept]);
    for (const [selector, visible] of Object.entries(before)) if (visible && after[selector] === false) problems.push(`${selector} not restored`);
    const leftovers = await page.locator("[data-dehype-suppressed]").count();
    if (leftovers) problems.push(`${leftovers} element(s) still marked suppressed`);
    const hiddenCount = (rebuild.suppressedElementCount ?? 0) + (rebuild.deemphasizedElementCount ?? 0) + (rebuild.rewrittenElementCount ?? 0);
    return problems.length
      ? { name, status: "fail", detail: problems.join("; ") }
      : { name, status: "pass", detail: `${hiddenCount} element(s) neutralized and restored` };
  } catch (error) {
    return { name, status: live ? "blocked" : "fail", detail: String(error?.message ?? error).split("\n")[0].slice(0, 160) };
  } finally {
    await page.close();
  }
}

async function sidePanelSmoke(extensionId) {
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await page.goto(`chrome-extension://${extensionId}/src/sidepanel/index.html#settings`);
    await page.waitForFunction(() => document.querySelector("#status")?.textContent !== "" &&
      !/Loading|正在載入/.test(document.querySelector("#status")?.textContent ?? ""), null, { timeout: 10_000 });
    const info = await page.evaluate(() => ({
      lang: document.documentElement.lang,
      status: document.querySelector("#status")?.textContent,
      clear: document.querySelector("#clear-data-button")?.textContent,
    }));
    await page.click("#clear-data-button");
    await page.click("#clear-data-confirm-button");
    await page.waitForFunction(() => (document.querySelector("#clear-data-status")?.textContent ?? "").length > 0, null, { timeout: 5_000 });
    const cleared = await page.textContent("#clear-data-status");
    if (errors.length) return { name: "side panel", status: "fail", detail: errors.join("; ") };
    return { name: "side panel", status: "pass", detail: `lang=${info.lang} · "${info.status}" · "${info.clear}" → "${cleared}"` };
  } catch (error) {
    return { name: "side panel", status: "fail", detail: [String(error?.message ?? error).split("\n")[0], ...errors].join("; ") };
  } finally {
    await page.close();
  }
}

async function retry(task, attempts = 20) {
  let last;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try { return await task(); } catch (error) { last = error; }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 250));
  }
  throw last;
}

async function textStillShown(page, selector) {
  return page.evaluate((target) => {
    const text = document.querySelector(target)?.textContent?.replace(/\s+/g, " ").trim();
    return Boolean(text) && document.body.innerText.replace(/\s+/g, " ").includes(text);
  }, selector);
}

async function hiddenBy(page, selector) {
  return page.evaluate((target) => {
    for (let node = document.querySelector(target); node; node = node.parentElement) {
      const marks = [...node.attributes].filter(({ name }) => name.startsWith("data-dehype")).map(({ name, value }) => `${name}=${value}`);
      if (marks.length || getComputedStyle(node).display === "none") {
        return `${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ""} ${marks.join(" ")}`.trim();
      }
    }
    return "unknown";
  }, selector);
}

async function visibility(page, selectors) {
  return page.evaluate((list) => Object.fromEntries(list.map((selector) => {
    const element = document.querySelector(selector);
    if (!element) return [selector, null];
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return [selector, style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0];
  })), selectors);
}
