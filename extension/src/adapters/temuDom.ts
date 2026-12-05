import type { ProductElement } from "../shared/productInfo";
import { standardShippingThreshold, type AuditSnapshot } from "../shared/promotionAudit";
import {
  DEHYPE_ELEMENT_ID,
  type NeutralizationPresentation,
  type NeutralizationReason,
} from "./productAdapter";


/**
 * Temu selectors, wording rules and value readers. DOM knowledge for Temu stays
 * inside the adapter boundary (this file, temuNeutralization.ts and the adapter).
 */
export type IdFactory = (element?: Element) => string;

export const DISCOUNT_SELECTOR = "._1lS1CJSS.PjdWJn3s";
export const SUPPRESSION_RULES = [
  {
    reason: "countdown",
    selectors: [
      '[data-testid*="countdown" i]',
      '[aria-label*="countdown" i]',
      '[class*="countdown" i]',
      '#mainHeader ._33LMUpZn',
    ],
  },
  {
    reason: "promotion",
    selectors: [
      "#mainStickyBenefitBar",
      '[data-dehype-persuasion]',
      '[data-testid*="coupon" i]',
      '[data-testid*="flash-sale" i]',
      '[data-testid*="lightning" i]',
      '[data-dehype-promotion-container]',
      "._2wEgFFPz.PjdWJn3s",
      "._188rnzBo.PjdWJn3s",
      ".Y3CaoPDB",
    ],
  },
  {
    reason: "gamification",
    selectors: ['[data-testid*="gamification" i]', '[data-testid*="spin" i]'],
  },
  {
    reason: "upsell",
    selectors: ['[data-testid*="upsell" i]'],
  },
  {
    reason: "recommendation",
    selectors: [
      "#goodsRecommend",
      '[data-testid*="recommendation" i]',
      '[class*="goodsRecommend"]',
      "._2z705OMN",
    ],
  },
] as const satisfies readonly {
  reason: NeutralizationReason;
  selectors: readonly string[];
}[];

export const TEXT_SUPPRESSION_RULES = [
  {
    reason: "countdown",
    pattern:
      /(?:\bends? in\b.*\b(?:days?|hours?|minutes?|seconds?)\b|\b\d{1,2}:\d{2}:\d{2}\b|倒數|倒计时)/i,
  },
  {
    reason: "scarcity",
    pattern: /(?:\bonly\s+\d+\s+left\b|僅剩\s*\d+|仅剩\s*\d+)/i,
  },
  {
    reason: "social-proof",
    pattern:
      /(?:^\s*\d+(?:[.,]\d+)?\s*[km萬万]?\+?\s*(?:sold|已售|售出)\s*$|(?:#\d+\s*)?(?:top rated|best[- ]seller|熱銷排行|热销排行))/i,
  },
  {
    reason: "promotion",
    pattern:
      /(?:^\s*big sale\s*$|^\s*\d+(?:[.,]\d+)?%\s*off(?:\s+on orders)?\s*$|after applying promos?|\binstallments? of\b|add .*eligible.*\boff\b|\b-?\d+%\s+now!.*add to cart|flash sale|lightning deal|labou?r day|limited time|special for you|限時(?:優惠|特價|搶購)?|限时(?:优惠|特价|抢购)?|閃購|闪购|領券|领券)/i,
  },
  {
    reason: "gamification",
    pattern: /(?:spin (?:to )?win|轉盤|转盘)/i,
  },
] as const satisfies readonly {
  reason: NeutralizationReason;
  pattern: RegExp;
}[];

export const DEEMPHASIS_RULES = [
  {
    reason: "promotion",
    presentation: "neutral-action",
    selectors: [
      '[data-testid*="add-to-cart" i]',
      "._3A7bjOr2._36RgGpaI",
    ],
  },
  {
    reason: "promotion",
    presentation: "neutral-surface",
    selectors: [".DQPvwQBO._3csHYvw1"],
  },
] as const satisfies readonly {
  reason: NeutralizationReason;
  presentation: NeutralizationPresentation;
  selectors: readonly string[];
}[];

export const PRIMARY_ACTION_TEXT =
  /^(?:add to cart|加入購物車|加入购物车|add to bag)(?:\s|$)/i;
export const CART_DESTINATION_TEXT = /^(?:go to cart|前往購物車|前往购物车)$/i;
export const PROMOTIONAL_CART_TEXT =
  /(?:^|\s)-?\d+(?:[.,]\d+)?%\s+now!?.*(?:\badd to cart!?|加入購物車!?|加入购物车!?)/i;
export const PROMOTIONAL_CARD_HEADING =
  /^\s*(?:big\s+sale|(?:amazing|great|top|hot)[\s\-–—:!]*(?:find|deal|pick|offer)s?)[!?.\s]*$/i;
export const URGENCY_BADGE_TEXT =
  /^\s*(?:last|final)[\s\-–—:!]*(?:day|\d{1,3})[!?.\s]*$/i;
export const DELIVERY_TEXT =
  /^(?:free shipping for this item|arrives? in .+|ships? earliest .+|此商品免運|此商品免运|預計.+送達|预计.+送达)/i;

export const SELECTORS = {
  name: ["._25g_jM0z", '[data-testid="product-title"]', "h1"],
  currentPrice: [
    '[data-testid="current-price"]',
    '[itemprop="price"]',
    '[data-price-type="sale"]',
  ],
  originalPrice: [
    '[data-testid="original-price"]',
    '[data-price-type="original"]',
    "#goods_price del",
    "#goods_price s",
  ],
  discount: [DISCOUNT_SELECTOR, '[data-testid="discount"]'],
  image: [
    '[data-testid="product-image"] img',
    "img[data-main-image]",
    '[itemprop="image"]',
  ],
  description: [
    '[data-testid="product-description"]',
    '[itemprop="description"]',
  ],
  stockAmount: [
    '[data-testid="stock"]',
    '[data-testid="stock-status"]',
    '[data-stock-status]',
    '[aria-label*="stock" i]',
  ],
} as const;

export const defaultIdFactory: IdFactory = (element) => {
  const existingId = element?.getAttribute(DEHYPE_ELEMENT_ID);
  if (existingId) return existingId;

  const id = crypto.randomUUID();
  element?.setAttribute(DEHYPE_ELEMENT_ID, id);
  return id;
};

export function findFirst(document: Document, selectors: readonly string[]): Element | undefined {
  for (const selector of selectors) {
    const element = document.querySelector(selector);
    if (element) return element;
  }
  return undefined;
}

export const SELECTED_VARIANT = [
  '[data-testid*="variant" i] [aria-checked="true"]',
  '[data-testid*="variant" i] [aria-selected="true"]',
  '[data-testid="selected-variant"]',
  '[data-variant-id][aria-checked="true"]',
  '[data-variant-id][aria-selected="true"]',
  '[data-sku-id][aria-checked="true"]',
  '[data-sku-id][aria-selected="true"]',
  '#rightContent [role="radio"][aria-checked="true"]',
] as const;

export const OFFER_HIDDEN = '[hidden], [aria-hidden="true"]';
export const VARIANT_SCOPE = '[data-variant-id], [data-sku-id]';
export const ITEM_SHIPPING = /^(?:free shipping (?:for|on) this item|this item ships free|此商品免[運运](?:費|费)?)[.!。]?$/i;
export const SELLER_SHIPPING_BANNER = /\b(Free shipping on orders (?:over|above|of at least) (?:[A-Z]{0,3}[$€£¥])\s*\d+(?:\.\d{1,2})? from this seller)[.!]?$/i;

export function promotionText(element: Element): string {
  const text = "innerText" in element && typeof element.innerText === "string"
    ? element.innerText.trim() || textValue(element) : textValue(element);
  const compact = text.replace(/[\u200B-\u200D\uFEFF]/g, "").replace(/\s+/g, " ").trim();
  // Temu can render the same discount badge twice within one node.
  return /^(\d+(?:[.,]\d+)?\s*%\s*off)\s*\1$/i.exec(compact)?.[1] ?? compact;
}

export function itemShippingWording(element: Element): string | undefined {
  const label = (element.getAttribute("aria-label") ?? "").trim();
  if (ITEM_SHIPPING.test(label)) return label;
  const text = promotionText(element);
  return ITEM_SHIPPING.test(text) ? text : undefined;
}

export function sellerShippingWording(element: Element): string | undefined {
  const label = (element.getAttribute("aria-label") ?? "").replace(/\s+/g, " ").trim();
  const text = promotionText(element);
  return (SELLER_SHIPPING_BANNER.exec(label) ?? SELLER_SHIPPING_BANNER.exec(text))?.[1]
    ?? [label, text].find((value) => standardShippingThreshold.test(value));
}

export function variantPricePair(document: Document, selected: Element | undefined): AuditSnapshot["prices"] {
  const selectedScope = selected?.closest(VARIANT_SCOPE);
  if (!selectedScope) return undefined;
  const ids = ["data-variant-id", "data-sku-id"].flatMap((attr) => {
    const value = selectedScope.getAttribute(attr)?.trim();
    return value ? [{ attr, value }] : [];
  });
  if (!ids.length) return undefined;
  const groups = Array.from(document.querySelectorAll(VARIANT_SCOPE)).filter((group) =>
    !group.closest(OFFER_HIDDEN) && ids.some(({ attr, value }) => group.getAttribute(attr)?.trim() === value) &&
    ids.every(({ attr, value }) => !group.hasAttribute(attr) || group.getAttribute(attr)?.trim() === value));
  const readPrices = (selectors: readonly string[]) => [...new Set(groups.flatMap((group) =>
    Array.from(group.querySelectorAll(selectors.join(",")))
      .filter((element) => element.closest(VARIANT_SCOPE) === group && !element.closest(OFFER_HIDDEN))
      .map(promotionText).filter((price) => price.length > 0 && price.length <= 50)))];
  const reference = readPrices(SELECTORS.originalPrice);
  const current = readPrices(SELECTORS.currentPrice);
  if (reference.length !== 1 || current.length !== 1 || reference[0] === current[0]) return undefined;
  return { reference: reference[0]!, current: current[0]! };
}

export function textValue(element: Element): string {
  return (element.textContent ?? "").replace(/\s+/g, " ").trim();
}

export function imageValue(element: Element): string {
  if (element instanceof HTMLImageElement) {
    return (element.currentSrc || element.src || element.getAttribute("src") || "").trim();
  }
  return (element.getAttribute("content") || element.getAttribute("src") || "").trim();
}

export function toProductElement(
  element: Element | undefined,
  idFactory: IdFactory,
  readValue: (element: Element) => string = textValue,
): ProductElement | undefined {
  if (!element) return undefined;
  const value = readValue(element);
  return value ? { id: idFactory(element), value } : undefined;
}

export function normalizePriceDisplay(rawValue: string): string | undefined {
  const compact = rawValue.replace(/\s+/g, " ").trim();
  const price = compact.match(
    /((?:CA|US|AU|NZ|HK|SG|NT)?[$€£¥₩₹])\s*([0-9][0-9.,'’]*)/i,
  );
  if (!price) return undefined;
  const estimated = /\best\.?\b/i.test(compact);
  return `${estimated ? "Estimated " : ""}${price[1]}${price[2]}`;
}

export function toPriceProductElement(
  element: Element | undefined,
  idFactory: IdFactory,
): ProductElement | undefined {
  if (!element) return undefined;
  const row = element.closest("#goods_price > div") ?? element;
  const visualText = Array.from(row.querySelectorAll('[aria-hidden="true"]'))
    .map((child) => child.textContent ?? "")
    .join("");
  const value =
    normalizePriceDisplay(visualText) ??
    normalizePriceDisplay(textValue(element));
  return value ? { id: idFactory(row), value } : undefined;
}

export function metadataElement(
  document: Document,
  selector: string,
  idFactory: IdFactory,
): ProductElement | undefined {
  return toProductElement(document.querySelector(selector) ?? undefined, idFactory, (element) =>
    (element.getAttribute("content") ?? "").trim(),
  );
}

export function nameFallback(
  document: Document,
  idFactory: IdFactory,
): ProductElement | undefined {
  const metadata = metadataElement(
    document,
    'meta[property="og:title"]',
    idFactory,
  );
  const value = (metadata?.value || document.title)
    .replace(/\s+-\s+Temu(?:\s+[^-]+)?$/i, "")
    .trim();
  return value ? { id: metadata?.id ?? idFactory(), value } : undefined;
}

/** Parse a localized price into decimal major units for ordering only. */
export function parseLocalizedPrice(rawValue: string): number | undefined {
  const numeric = rawValue.match(/[0-9][0-9\s.,'’]*/)?.[0];
  if (!numeric) return undefined;

  const compact = numeric.replace(/[\s'’]/g, "");
  const lastDot = compact.lastIndexOf(".");
  const lastComma = compact.lastIndexOf(",");
  const separatorIndex = Math.max(lastDot, lastComma);
  let normalized: string;

  if (lastDot >= 0 && lastComma >= 0) {
    const decimal = compact.charAt(separatorIndex);
    const grouping = decimal === "." ? "," : ".";
    normalized = compact.replaceAll(grouping, "").replace(decimal, ".");
  } else if (separatorIndex >= 0) {
    const separator = compact.charAt(separatorIndex);
    const groups = compact.split(separator);
    const trailing = groups.at(-1) ?? "";
    const isGrouping =
      trailing.length === 3 &&
      (groups.length > 2 || (groups[0]?.length ?? 0) <= 3);
    normalized = isGrouping
      ? groups.join("")
      : `${groups.slice(0, -1).join("")}.${trailing}`;
  } else {
    normalized = compact;
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function genericPriceElements(
  document: Document,
  idFactory: IdFactory,
): ProductElement[] {
  const elements = Array.from(document.querySelectorAll("._14At0Pe5"))
    .filter((element) => !element.closest(DISCOUNT_SELECTOR))
    .filter((element) =>
      /(?:[$€£¥₩₹]|(?:NT|US|CA|AU|HK|SG)\$)\s*\d/i.test(textValue(element)),
    )
    .map((element) => toPriceProductElement(element, idFactory))
    .filter((element): element is ProductElement => {
      return element !== undefined && parseLocalizedPrice(element.value) !== undefined;
    })
    .filter(
      (element, index, elements) =>
        elements.findIndex(
          (candidate) =>
            candidate.id === element.id || candidate.value === element.value,
        ) === index,
    );

  const explicitCurrency = elements
    .map(({ value }) => value.match(/^(?:Estimated )?((?:CA|US|AU|NZ|HK|SG|NT)\$)/i)?.[1])
    .filter((currency): currency is string => currency !== undefined);
  const sharedCurrency = new Set(explicitCurrency).size === 1
    ? explicitCurrency[0]
    : undefined;
  return elements
    .map((element) => ({
      ...element,
      value: sharedCurrency
        ? element.value.replace(/^(Estimated )?\$/, `$1${sharedCurrency}`)
        : element.value,
    }))
    .slice(0, 2);
}
