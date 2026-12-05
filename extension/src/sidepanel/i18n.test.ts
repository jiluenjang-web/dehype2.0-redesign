import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { localizeDocument, t } from "./i18n";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const english = JSON.parse(read("extension/_locales/en/messages.json")) as Record<string, { message: string }>;
const chinese = JSON.parse(read("extension/_locales/zh_TW/messages.json")) as Record<string, { message: string }>;
const pages = ["extension/src/sidepanel/index.html", "extension/src/sidepanel/decisionReplay.html"];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("side panel localization", () => {
  it("falls back to the English text when chrome.i18n is unavailable", () => {
    vi.stubGlobal("chrome", {});
    expect(t("missing", "Hello {0}", "Dehype")).toBe("Hello Dehype");
  });

  it("uses the selected catalog and fills placeholders", () => {
    vi.stubGlobal("chrome", { i18n: { getMessage: (key: string) => (key === "replayMeta" ? chinese.replayMeta!.message : "") } });
    expect(t("replayMeta", "{0} events · started {1}", 3, "10:00")).toBe("3 筆事件 · 開始於 10:00");
  });

  it("localizes marked text and attributes without parsing HTML", () => {
    vi.stubGlobal("chrome", { i18n: { getMessage: (key: string) => chinese[key]?.message ?? "" } });
    document.body.innerHTML = `<button data-i18n="save">Save</button>
      <input data-i18n-attr="placeholder:apiKeyPlaceholder" placeholder="Enter your API key">`;
    localizeDocument(document);
    expect(document.querySelector("button")!.textContent).toBe("儲存");
    expect(document.querySelector("input")!.getAttribute("placeholder")).toBe("輸入你的 API 金鑰");
    expect(document.documentElement.lang).toBe("zh-Hant-TW");
  });

  it("keeps the English catalog identical to the markup fallback and both catalogs in sync", () => {
    expect(Object.keys(chinese).sort()).toEqual(Object.keys(english).sort());
    for (const page of pages) {
      const html = read(page);
      for (const [, key, text] of html.matchAll(/data-i18n="([^"]+)"[^>]*>([^<]*)</g)) {
        expect(english[key!]?.message, `${page} ${key}`).toBe(text);
      }
      for (const [, pairs] of html.matchAll(/data-i18n-attr="([^"]+)"/g)) {
        for (const pair of pairs!.split(";")) expect(english[pair.split(":")[1]!], pair).toBeDefined();
      }
    }
  });

  it("keeps store listing text within Chrome Web Store limits", () => {
    for (const catalog of [english, chinese]) {
      expect(catalog.appName!.message.length).toBeLessThanOrEqual(45);
      expect(catalog.appDescription!.message.length).toBeLessThanOrEqual(132);
    }
  });
});
