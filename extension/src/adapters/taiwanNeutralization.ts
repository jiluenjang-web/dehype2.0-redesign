import type { NeutralizationReason, NeutralizationTarget } from "./productAdapter";
import { isUsRetailer, type Retailer } from "../shared/retailers";
import { momoProductSummary } from "./momoProductAdapter";
import { pchomeProductSummary } from "./pchomeProductAdapter";
import { shopeeProductSummary } from "./shopeeProductAdapter";
import { visibleProductText } from "./taiwanProductReader";
import { usProductSummary, usProductTitles } from "./usProductAdapter";

const summarySelectors: Record<Retailer, string> = {
  shopee: shopeeProductSummary, momo: momoProductSummary, pchome: pchomeProductSummary,
  ...usProductSummary,
};
const titleSelectors: Record<Retailer, string> = {
  shopee: 'h1[itemprop="name"], h1.auau1S, .product-briefing h1',
  momo: '[data-testid="goods-name-content"], .prdName, h1',
  pchome: '[data-regression="prod_info_name"], h1',
  ...usProductTitles,
};

interface CopyPart {
  node: Text;
  original: string;
  value: string;
}

export interface TaiwanProductCopy {
  field: "name" | "description";
  value: string;
  parts: CopyPart[];
}

const descriptionSelectors: Record<Retailer, string> = {
  shopee: '[itemprop="description"], [data-testid="product-description"]',
  momo: '[data-testid="goods-description"], [itemprop="description"]',
  pchome: '.c-blockCombine__list--prodSlogan, [itemprop="description"]',
  amazon: '#feature-bullets > ul, #feature-bullets ul.a-unordered-list, #productDescription, [itemprop="description"]',
  ebay: '.d-item-description p, #item-description p, [data-testid="item-description"] p, [itemprop="description"]',
};

export function readTaiwanProductCopy(root: HTMLElement, retailer: Retailer): TaiwanProductCopy[] {
  // PChome applies a button role to the whole product briefing, including its plain-text title and description.
  const roleButton = retailer === "pchome" ? '[role="button"]:not(div.c-boxGrid__item--prodBriefingArea)' : '[role="button"]';
  const interactive = `a, button, ${roleButton}, [contenteditable]`;
  const fields = [
    ["name", titleSelectors[retailer], 300],
    ["description", descriptionSelectors[retailer], 600],
  ] as const;
  const copy: TaiwanProductCopy[] = [];
  for (const [field, selector, limit] of fields) {
    for (const element of root.querySelectorAll<HTMLElement>(selector)) {
      const bullets = field === "description" ? element.querySelectorAll(":scope > li, :scope > p") : [];
      const parts: CopyPart[] = [];
      let length = 0;
      for (const item of bullets.length ? bullets : [element]) {
        if (item.closest(interactive) || !visibleProductText(item)) continue;
        const textContainer = retailer === "amazon" ? item.querySelector(":scope > .a-list-item:only-child") ?? item : item;
        const nodes = Array.from(textContainer.childNodes).filter(
          (node): node is Text => node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim()),
        );
        const node = nodes[0];
        if (nodes.length !== 1 || !node) continue;
        const original = node.data;
        const value = original.replace(/\s+/g, " ").trim();
        if (/https?:\/\/|www\.|\S@\S/i.test(value)) continue;
        if (length + value.length > limit) break;
        parts.push({ node, original, value });
        length += value.length + 1;
      }
      if (parts.length === 0) continue;
      copy.push({ field, value: parts.map(({ value }) => value).join("\n"), parts });
      break;
    }
  }
  return copy;
}

export function usableTaiwanRewrite(original: string, output: string | undefined, retailer?: Retailer): string | undefined {
  const value = output?.replace(/\s+/g, " ").trim();
  if (!value || value === original || value.length > 600 || /[<>]|https?:\/\/|www\.|\S@\S/i.test(value)) return undefined;
  // Keep model numbers, brand names in Latin script, and numeric specifications intact.
  const factsIn = (copy: string): string => {
    const normalized = copy.normalize("NFKC");
    const facts = retailer && isUsRetailer(retailer)
      ? normalized.replace(/\b(?:best seller|best-selling|limited[- ]time (?:deal|offer)|hot deal|must-have|shop now|buy now|premium quality|hurry)\b/gi, "").toLowerCase()
      : normalized;
    return (facts.match(/[\d.,/+-]*\d[\d.,/+-]*|[a-z]+/gi) ?? []).sort().join(" ");
  };
  return factsIn(value) === factsIn(original) ? value : undefined;
}

type Rule = { selector: string; reason: NeutralizationReason; match?: (element: HTMLElement) => boolean };
const text = (element: Element | null): string => (element?.textContent ?? "").replace(/\s+/g, " ").trim();
const cardOffer = (element: HTMLElement): boolean => /(?:刷|聯名)\s*(?:mo(?:mo)?卡|卡)|聯名卡|(?:登記|登錄).{0,12}(?:送|抽|回饋)/i.test(text(element));

const commonRules: Rule[] = [
  { selector: '[data-testid="voucher-card"], [data-testid="product-voucher"], [data-testid="product-shipping-promotion"]', reason: "promotion" },
  { selector: '[data-testid="countdown"], [data-testid="promotion-countdown"]', reason: "countdown" },
  { selector: '[data-testid="low-stock-badge"]', reason: "scarcity" },
  { selector: '[data-testid="bestseller-badge"], [data-testid="trending-badge"]', reason: "social-proof" },
];
const rules: Record<Retailer, Rule[]> = {
  shopee: [
    { selector: '.mini-vouchers, [role="tooltip"]:has(.voucher-ticket-list__list), .product-shop-vouchers__voucher', reason: "promotion" },
    { selector: "p", reason: "promotion", match: (element) => /^券後價\s*[>›]?$/.test(text(element)) },
    { selector: "section:has(> h2), div:has(> h2)", reason: "upsell",
      match: (element) => /^(?:促銷組合|加購優惠|加價購)$/.test(text(element.querySelector(":scope > h2"))) },
    // Flash-sale banners carry their own countdown; match on visible text so
    // the rule survives class-name changes.
    { selector: "div, section", reason: "countdown",
      match: (element) => element.childElementCount <= 6 && /^(?:限時特賣|蝦皮特賣|閃購)\s*(?:結束於|倒數)?\s*[\d:\s]*$/.test(text(element)) },
  ],
  momo: [
    { selector: '.prdPromotion li, .prdCoupon li, [data-testid="momo-promotion"]', reason: "promotion" },
    { selector: '.py-5 a[href*="/edm/"]', reason: "promotion", match: cardOffer },
    { selector: ".py-5 > div", reason: "promotion",
      match: (element) => /^(?:單品|商店|單店)?(?:優惠券|折價券|抵用券)[\s:：]/.test(text(element)) },
  ],
  pchome: [
    { selector: '[data-regression="prod_promotions"], [data-regression="prod_discount"], [data-regression="prod_coupon"]', reason: "promotion" },
    { selector: '[data-regression="prod_info_payment"] a', reason: "promotion", match: cardOffer },
    { selector: '[data-regression="prod_discount_title"], [data-regression="prod_promoItem"]', reason: "promotion" },
  ],
  amazon: [
    { selector: '#dealBadge_feature_div, .savingsPercentage, #couponFeature .couponLabelText, #couponText, #acBadge_feature_div', reason: "promotion" },
    { selector: '#socialProofingAsinFaceout_feature_div, #socialProofingAsinFaceout', reason: "social-proof" },
    { selector: '#availability span.a-color-price', reason: "scarcity", match: (element) => /^only\s+\d+\s+left\b/i.test(text(element)) },
    { selector: '#buybox-see-collection, #attach-sidesheet, #sp_detail, #sponsoredProducts_feature_div', reason: "upsell" },
  ],
  ebay: [
    { selector: '.x-price-transparency--discount, .x-coupon, .x-deals', reason: "promotion" },
    { selector: '.x-price-section [class*="countdown"], .x-price-section [class*="endTime"], .x-timer', reason: "countdown" },
    { selector: '.x-quantity__availability', reason: "scarcity", match: (element) => /^(?:last one|only one left|only \d+ left)$/i.test(text(element)) },
    { selector: '.x-watch-count, .x-social-proof, .x-urgency', reason: "social-proof" },
    { selector: '#RightSummaryPanel :is(span, small), .x-price-section :is(span, small)', reason: "promotion",
      match: (element) => element.childElementCount === 0 && /^\(\d+(?:\.\d+)?%\s+off\)$/i.test(text(element)) },
    { selector: '#RightSummaryPanel :is(div, span), .x-price-section :is(div, span)', reason: "countdown",
      match: (element) => /^sale ends in:[\d:\sdhms]*$/i.test(text(element)) },
  ],
};

const purchaseAction = /購物[車袋]|結帳|立即購買|直接購買|立即訂購|到貨通知|add to (?:cart|bag)|buy (?:it )?now|place bid|make offer|checkout/i;
const facts = 'h1, form, input, select, textarea, [role="radio"], [role="radiogroup"], [aria-pressed="true"], [aria-selected="true"], [itemprop="price"], .pyzxvq, .selection-box-selected, .selection-box-unselected, .product-variation, [data-testid="goods-info"], [data-testid="price-primary-row"], .primary-price, .c-detailCol__specItem--prodSpec, [data-regression="prod_price"], [data-regression^="product_button_"]';
const controls = 'button, a, [role="button"], [aria-label], [title]';

export function findTaiwanNeutralRoot(document: Document, retailer: Retailer): HTMLElement | undefined {
  return document.querySelector<HTMLElement>(summarySelectors[retailer]) ??
    document.querySelector<HTMLElement>("main") ?? undefined;
}

export function findTaiwanNeutralizationTargets(root: HTMLElement, retailer: Retailer): NeutralizationTarget[] {
  const targets = new Map<HTMLElement, NeutralizationReason>();
  const controlsAndFacts = isUsRetailer(retailer) ? `${facts}, #productTitle, .a-price, .x-price-primary, .x-msku-evo, [id^="variation_"], #add-to-cart-button, #buy-now-button, #atcBtn_btn_1, #binBtn_btn_1, #bidBtn_btn_1` : facts;
  for (const { selector, reason, match } of [...rules[retailer], ...commonRules]) {
    for (const element of root.querySelectorAll<HTMLElement>(selector)) {
      if (targets.has(element) || (match && !match(element))) continue;
      if (element.matches(controlsAndFacts) || element.querySelector(controlsAndFacts) || /不適用(?:折價券|優惠券|抵用券)/.test(text(element))) continue;
      if (element.closest('form, [role="radiogroup"], [aria-hidden="true"], [hidden]')) continue;
      const actions = [...(element.matches(controls) ? [element] : []), ...element.querySelectorAll(controls)];
      if (actions.some((action) => purchaseAction.test(
        [text(action), action.getAttribute("aria-label"), action.getAttribute("title")].join(" "),
      ))) continue;
      targets.set(element, reason);
    }
  }
  return Array.from(targets, ([element, reason]): NeutralizationTarget => {
    if (isUsRetailer(retailer) && reason === "scarcity" && element.childElementCount === 0) {
      const count = /^only (\d+) left\b/i.exec(text(element))?.[1] ?? "1";
      return { element, reason, action: "rewrite-text", presentation: "neutral-fact", replacementText: `${count} available` };
    }
    if (retailer === "ebay" && element.matches('.x-price-transparency--discount') && element.childElementCount === 0) {
      const reference = /^(Was\s+.*?)\s*\([^)]*off\)\s*$/i.exec(text(element))?.[1];
      if (reference) return { element, reason, action: "rewrite-text", presentation: "neutral-fact", replacementText: reference };
    }
    if (isUsRetailer(retailer) && reason === "scarcity") {
      return { element, reason, action: "deemphasize", presentation: "neutral-fact" };
    }
    return { element, reason, action: "suppress", presentation: "hidden-container" };
  }).filter(({ element }) => {
    for (let parent = element.parentElement; parent && parent !== root; parent = parent.parentElement) {
      if (targets.has(parent)) return false;
    }
    return true;
  });
}
