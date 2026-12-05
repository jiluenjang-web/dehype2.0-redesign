import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { productPageRetailer, readPromotionPage } from "../extension/src/adapters/promotionPageAdapters";
import { findTaiwanNeutralRoot, findTaiwanNeutralizationTargets } from "../extension/src/adapters/taiwanNeutralization";
import { TemuProductAdapter } from "../extension/src/adapters/temuProductAdapter";
import type { Retailer } from "../extension/src/shared/retailers";
import { isSupportedTemuProductUrl } from "../extension/src/shared/temuUrl";

interface SnapshotCase {
  retailer: Retailer | "temu";
  file: string;
  url: string;
  name: string;
  price: string;
  variant: string;
  hidden: string[];
  kept: string[];
}

const fixtureRoot = resolve(process.cwd(), "tests/fixtures/retailers");
const { cases } = JSON.parse(readFileSync(resolve(fixtureRoot, "cases.json"), "utf8")) as { cases: SnapshotCase[] };

function load(file: string): void {
  const html = readFileSync(resolve(fixtureRoot, file), "utf8");
  const parsed = new DOMParser().parseFromString(html, "text/html");
  document.head.replaceChildren(...Array.from(parsed.head.childNodes, (node) => document.importNode(node, true)));
  document.body.replaceChildren(...Array.from(parsed.body.childNodes, (node) => document.importNode(node, true)));
}

/**
 * Snapshot regression tests. When a retailer changes its markup, refresh the
 * fixture with `node scripts/acceptance/capture-snapshot.mjs` and update the
 * adapter until these pass again.
 */
describe("retailer snapshot fixtures", () => {
  it("covers all six supported retailers", () => {
    expect(cases.map(({ retailer }) => retailer).sort()).toEqual(["amazon", "ebay", "momo", "pchome", "shopee", "temu"]);
  });

  const retailCases = cases.filter((fixture): fixture is SnapshotCase & { retailer: Retailer } => fixture.retailer !== "temu");
  for (const fixture of retailCases) {
    it(`${fixture.retailer}: reads the product facts`, () => {
      load(fixture.file);
      expect(productPageRetailer(fixture.url)).toBe(fixture.retailer);
      const snapshot = readPromotionPage(document, fixture.url, false);
      expect(snapshot.product).toBe(fixture.name);
      // Taiwan retailers expose the selected option's price as a preview.
      expect(snapshot.preview?.price ?? snapshot.currentPrice).toBe(fixture.price);
      expect(snapshot.variant).toContain(fixture.variant);
    });

    it(`${fixture.retailer}: targets promotional surfaces and leaves product facts alone`, () => {
      load(fixture.file);
      const root = findTaiwanNeutralRoot(document, fixture.retailer)!;
      expect(root).toBeTruthy();
      const targets = findTaiwanNeutralizationTargets(root, fixture.retailer).map(({ element }) => element);
      const covered = (element: Element) => targets.some((target) => target === element || target.contains(element));
      for (const selector of fixture.hidden) {
        expect(covered(document.querySelector(selector)!), `${selector} should be neutralized`).toBe(true);
      }
      for (const selector of fixture.kept) {
        const element = document.querySelector(selector)!;
        expect(element, selector).toBeTruthy();
        expect(covered(element), `${selector} must stay visible`).toBe(false);
      }
    });
  }

  it("temu: reads the product facts", () => {
    const fixture = cases.find(({ retailer }) => retailer === "temu")!;
    load(fixture.file);
    expect(isSupportedTemuProductUrl(fixture.url)).toBe(true);
    const product = new TemuProductAdapter(() => "id").extractProductInfo(document, fixture.url);
    expect(product.name.value).toBe(fixture.name);
    expect(product.currentPrice?.value).toBe(fixture.price);
    expect(product.selectedVariant).toBe(fixture.variant);
  });
});
