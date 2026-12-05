import { isSupportedTemuProductUrl } from "../shared/temuUrl";
import type { ProductInfo } from "../shared/productInfo";
import { cleanAuditText, MAX_AUDIT_LINES, type AuditLine, type AuditSnapshot } from "../shared/promotionAudit";
import {
  DEHYPE_ELEMENT_ID,
  type NeutralizationTarget,
  type ProductAdapter,
} from "./productAdapter";

import { SUPPRESSION_RULES, TEXT_SUPPRESSION_RULES, DEEMPHASIS_RULES, CART_DESTINATION_TEXT, PROMOTIONAL_CART_TEXT, PROMOTIONAL_CARD_HEADING, DELIVERY_TEXT, SELECTORS, defaultIdFactory, findFirst, SELECTED_VARIANT, OFFER_HIDDEN, ITEM_SHIPPING, promotionText, itemShippingWording, sellerShippingWording, variantPricePair, textValue, imageValue, toProductElement, toPriceProductElement, metadataElement, nameFallback, parseLocalizedPrice, genericPriceElements, type IdFactory } from "./temuDom";
import { addTargets, findPromotionalContainer, elementsWithOwnText, findStandalonePromotionContainers, interactiveElementsWithText, primaryActionControls, isPrimaryActionControl, neutralCartText, promotionalCartTextElement, findRedundantPromotionalCartControls, findUpperPromotionalCartCards, findUrgencyBadgeContainers, intersectsAny, isVisibleUsableControl } from "./temuNeutralization";

export { parseLocalizedPrice } from "./temuDom";

export class TemuProductAdapter implements ProductAdapter {
  public constructor(private readonly idFactory: IdFactory = defaultIdFactory) {}

  public isSupportedPage(rawUrl: string): boolean {
    return isSupportedTemuProductUrl(rawUrl);
  }

  public extractPromotionSnapshot(document: Document, pageUrl: string): AuditSnapshot {
    if (!this.isSupportedPage(pageUrl)) throw new Error("Open a Temu product page to check its offer.");
    const product = cleanAuditText(findFirst(document, SELECTORS.name)?.textContent ??
      document.querySelector('meta[property="og:title"]')?.getAttribute("content") ?? "");
    if (!product || /^(?:temu|access denied|security check|verify you are human)[.!]?$/i.test(product)) {
      throw new Error("The product details did not load. Wait for the Temu product page and try again.");
    }
    const variant = findFirst(document, SELECTED_VARIANT);
    const lines: AuditLine[] = [];
    const seen = new Set<string>();
    // A product shipping quote may be plain text with no promotion test ID.
    const offerControls = document.querySelectorAll('#rightContent :is(button, [role="button"], [aria-label], p, span, div)');
    for (const control of offerControls) {
      if (control.closest(`${OFFER_HIDDEN}, form, #goodsRecommend, [data-testid*="recommend" i]`) ||
        (document.defaultView && !control.getClientRects().length)) continue;
      const quote = sellerShippingWording(control);
      if (quote && !seen.has(quote)) {
        seen.add(quote);
        lines.push({ role: "claim", text: quote });
      }
      if (lines.length >= 3) break;
    }
    const selectors = {
      detail: '[data-testid*="coupon-terms" i], [data-testid*="promotion-terms" i], [data-testid*="discount-terms" i], [data-testid*="shipping" i], [data-testid*="delivery" i]',
      claim: `${SELECTORS.discount.join(",")}, [data-testid*="coupon" i], [data-testid*="promo" i], [data-testid*="free-shipping" i], #mainStickyBenefitBar, [data-dehype-promotion-container]`,
    };
    for (const role of ["detail", "claim"] as const) {
      for (const element of document.querySelectorAll(selectors[role])) {
        if (lines.length >= (role === "detail" ? 8 : MAX_AUDIT_LINES)) break;
        if (element.closest('[hidden], [aria-hidden="true"], form') ||
          (role === "detail" && element.matches('[data-testid*="free-shipping" i]')) ||
          element.querySelector("input, textarea, select, form") ||
          (role === "claim" && (element.matches(selectors.detail) && !element.matches('[data-testid*="free-shipping" i]') ||
            element.querySelector(selectors.detail)))) continue;
        const raw = (element.closest("#rightContent") ? sellerShippingWording(element) : undefined) ??
          itemShippingWording(element) ?? promotionText(element);
        if (!raw || raw.length > 220 || seen.has(raw)) continue;
        seen.add(raw);
        lines.push({ role, text: cleanAuditText(raw) });
      }
    }
    const hasShippingBanner = lines.some((row) => row.role === "claim" && /^(?:free shipping|免[運运])[.!。]?$/i.test(row.text));
    const shipping = lines.find((row) => row.role === "detail" && ITEM_SHIPPING.test(row.text));
    if (shipping && !hasShippingBanner) shipping.role = "claim";
    if (!shipping && lines.length < MAX_AUDIT_LINES) {
      const root = document.querySelector("main, #goods_detail") ?? document.body;
      const nodes = Array.from(root.querySelectorAll('button, [role="button"], [aria-label], span, p, div')).slice(0, 6000);
      for (const element of nodes) {
        if (element.closest(`${OFFER_HIDDEN}, form, #mainHeader, #goodsRecommend, [data-testid*="recommend" i]`) ||
          (document.defaultView && !element.getClientRects().length)) continue;
        const explicit = itemShippingWording(element);
        if (!explicit || seen.has(explicit)) continue;
        lines.push({ role: hasShippingBanner ? "detail" : "claim", text: explicit });
        break;
      }
    }
    const prices = variantPricePair(document, variant);
    const variantName = variant ? cleanAuditText(textValue(variant)) : "";
    return {
      product,
      ...(variantName && { variant: variantName }),
      ...(prices && { prices }),
      lines,
    };
  }

  public extractProductInfo(document: Document, pageUrl: string): ProductInfo & { selectedVariant?: string } {
    if (!this.isSupportedPage(pageUrl)) {
      throw new Error("The page is not a supported Temu product page.");
    }

    const visibleName = toProductElement(findFirst(document, SELECTORS.name), this.idFactory);
    if (!visibleName && /(?:安全[验驗][证證]|security verification)\s*(?:请|請|please)/i.test(
      document.body?.innerText ?? document.body?.textContent ?? "",
    )) {
      throw new Error("Complete the Temu verification before continuing.");
    }
    const name = visibleName ?? nameFallback(document, this.idFactory);
    if (!name) throw new Error("The Temu product name could not be extracted.");

    let currentPrice = toPriceProductElement(
      findFirst(document, SELECTORS.currentPrice),
      this.idFactory,
    );
    let originalPrice = toPriceProductElement(
      findFirst(document, SELECTORS.originalPrice),
      this.idFactory,
    );

    if (!currentPrice && !originalPrice) {
      const prices = genericPriceElements(document, this.idFactory);
      if (prices.length === 1) {
        currentPrice = prices[0];
      } else if (prices.length === 2) {
        const first = prices[0];
        const second = prices[1];
        if (first && second) {
          const firstValue = parseLocalizedPrice(first.value);
          const secondValue = parseLocalizedPrice(second.value);
          if (firstValue !== undefined && secondValue !== undefined) {
            [originalPrice, currentPrice] =
              firstValue >= secondValue ? [first, second] : [second, first];
          }
        }
      }
    }

    const discount = Array.from(
      document.querySelectorAll(SELECTORS.discount.join(",")),
    )
      .filter((element) => /\d+(?:[.,]\d+)?\s*%/i.test(textValue(element)))
      .map((element) => toProductElement(element, this.idFactory))
      .find((element) => element !== undefined);
    const image =
      toProductElement(
        findFirst(document, SELECTORS.image),
        this.idFactory,
        imageValue,
      ) ??
      metadataElement(document, 'meta[property="og:image"]', this.idFactory);
    const description =
      toProductElement(
        findFirst(document, SELECTORS.description),
        this.idFactory,
      ) ??
      metadataElement(document, 'meta[name="description"]', this.idFactory) ??
      metadataElement(document, 'meta[property="og:description"]', this.idFactory);
    const stockAmount = toProductElement(
      findFirst(document, SELECTORS.stockAmount),
      this.idFactory,
    );

    const variant = findFirst(document, SELECTED_VARIANT);
    const selectedVariant = variant && cleanAuditText(variant.getAttribute("aria-label") || textValue(variant));
    const productInfo: ProductInfo & { selectedVariant?: string } = { name, ...(selectedVariant && { selectedVariant }) };
    if (originalPrice) productInfo.originalPrice = originalPrice;
    if (currentPrice) productInfo.currentPrice = currentPrice;
    if (discount) productInfo.discount = discount;
    if (image) productInfo.image = image;
    if (description) productInfo.description = description;
    if (stockAmount) productInfo.stockAmount = stockAmount;
    return productInfo;
  }

  public isProductReadyForReplay(document: Document, product: ProductInfo): boolean {
    const productImage = findFirst(document, SELECTORS.image);
    return Boolean(product.currentPrice || product.originalPrice ||
      (productImage?.tagName === "IMG" && !productImage.closest('[hidden], [aria-hidden="true"]')));
  }

  public findNeutralizationTargets(document: Document): NeutralizationTarget[] {
    const targets = new Map<HTMLElement, NeutralizationTarget>();
    const protectedCartDestinations = interactiveElementsWithText(
      document,
      CART_DESTINATION_TEXT,
    );

    for (const rule of SUPPRESSION_RULES) {
      addTargets(
        targets,
        document.querySelectorAll<HTMLElement>(rule.selectors.join(",")),
        "suppress",
        rule.reason,
        "hidden-container",
      );
    }
    for (const rule of TEXT_SUPPRESSION_RULES) {
      const textTargets = elementsWithOwnText(document, rule.pattern).filter(
        (element) =>
          rule.reason !== "promotion" ||
          element.closest('button, [role="button"]') === null,
      );
      addTargets(
        targets,
        rule.reason === "countdown" || rule.reason === "promotion"
          ? textTargets.map((element) =>
              findPromotionalContainer(document, element),
            )
          : textTargets,
        "suppress",
        rule.reason,
        "hidden-container",
      );
    }
    for (const rule of DEEMPHASIS_RULES) {
      addTargets(
        targets,
        document.querySelectorAll<HTMLElement>(rule.selectors.join(",")),
        "deemphasize",
        rule.reason,
        rule.presentation,
      );
    }
    addTargets(
      targets,
      findStandalonePromotionContainers(
        document,
        PROMOTIONAL_CARD_HEADING,
      ),
      "suppress",
      "promotion",
      "hidden-container",
    );
    addTargets(
      targets,
      primaryActionControls(document),
      "deemphasize",
      "promotion",
      "neutral-action",
    );
    addTargets(
      targets,
      interactiveElementsWithText(document, DELIVERY_TEXT),
      "deemphasize",
      "promotion",
      "neutral-fact",
    );
    addTargets(
      targets,
      findUrgencyBadgeContainers(document),
      "suppress",
      "countdown",
      "hidden-container",
    );
    addTargets(
      targets,
      findUpperPromotionalCartCards(document),
      "remove",
      "promotion",
      "removed-container",
    );
    addTargets(
      targets,
      findRedundantPromotionalCartControls(document),
      "suppress",
      "promotion",
      "hidden-container",
    );
    // Choose a surviving commerce control before filtering destructive targets.
    const commerceControls = Array.from(
      document.querySelectorAll<HTMLElement>('button, [role="button"]'),
    ).filter((control) =>
      isPrimaryActionControl(control) ||
      PROMOTIONAL_CART_TEXT.test(textValue(control)),
    );
    const removalTargets = [...targets.values()].filter(({ action }) => action !== "deemphasize");
    const usableControls = commerceControls.filter(isVisibleUsableControl);
    const retainedControls = usableControls.filter((control) =>
      !removalTargets.some(({ element }) => element.contains(control)) &&
      isPrimaryActionControl(control),
    );
    if (retainedControls.length === 0) {
      const fallback = usableControls.find((control) =>
        !removalTargets.some(({ element, action }) => action === "remove" && element.contains(control)),
      ) ?? usableControls[0] ?? commerceControls[0];
      if (fallback) retainedControls.push(fallback);
    }
    for (const control of retainedControls) {
      const replacementText = neutralCartText(textValue(control));
      const rewriteElement = replacementText
        ? promotionalCartTextElement(control)
        : undefined;
      const targetElement = rewriteElement ?? control;
      targets.set(targetElement, {
        element: targetElement,
        action: rewriteElement ? "rewrite-text" : "deemphasize",
        reason: "promotion",
        presentation: "neutral-action",
        ...(rewriteElement && replacementText ? { replacementText } : {}),
      });
    }

    return [...targets.values()].filter(
      ({ element, action }) =>
        !intersectsAny(element, protectedCartDestinations) &&
        (action === "deemphasize" ||
          action === "rewrite-text" ||
          (!element.hasAttribute(DEHYPE_ELEMENT_ID) &&
            !element.querySelector(`[${DEHYPE_ELEMENT_ID}]`) &&
            !intersectsAny(element, retainedControls))),
    );
  }

  public findNeutralLayoutRoot(document: Document): HTMLElement | undefined {
    return (
      document.querySelector<HTMLElement>("#main_scale > .baseContent") ??
      document.querySelector<HTMLElement>('.baseContent[role="main"]') ??
      undefined
    );
  }
}
