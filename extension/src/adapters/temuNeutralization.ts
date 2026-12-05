import {
  DEHYPE_ELEMENT_ID,
  type NeutralizationAction,
  type NeutralizationPresentation,
  type NeutralizationReason,
  type NeutralizationTarget,
} from "./productAdapter";

import { PRIMARY_ACTION_TEXT, CART_DESTINATION_TEXT, PROMOTIONAL_CART_TEXT, PROMOTIONAL_CARD_HEADING, URGENCY_BADGE_TEXT, textValue } from "./temuDom";

/** Helpers that locate Temu promotional surfaces for Neutral Rebuild. */
export function addTargets(
  targets: Map<HTMLElement, NeutralizationTarget>,
  elements: Iterable<HTMLElement>,
  action: NeutralizationAction,
  reason: NeutralizationReason,
  presentation: NeutralizationPresentation,
): void {
  for (const element of elements) {
    const existing = targets.get(element);
    if (existing?.action === "suppress") continue;
    targets.set(element, { element, action, reason, presentation });
  }
}

export function findPromotionalContainer(
  document: Document,
  element: HTMLElement,
): HTMLElement {
  if (element.closest("#goods_price")) return element;

  const managedContainer = element.closest<HTMLElement>(
    "[data-dehype-suppressed]",
  );
  if (
    managedContainer &&
    managedContainer.id !== "mainHeader" &&
    managedContainer.id !== "rightContent" &&
    !managedContainer.hasAttribute(DEHYPE_ELEMENT_ID)
  ) {
    return managedContainer;
  }

  const viewWidth = document.defaultView?.innerWidth ?? 0;
  const candidates: HTMLElement[] = [];
  let current: HTMLElement | null = element;
  for (let depth = 0; current && depth < 10; depth += 1) {
    if (
      current.id === "mainHeader" ||
      current.id === "rightContent" ||
      current.hasAttribute(DEHYPE_ELEMENT_ID)
    ) {
      break;
    }
    const bounds = current.getBoundingClientRect();
    const text = textValue(current);
    if (
      bounds.height > 0 &&
      bounds.height <= 120 &&
      text.length <= 700 &&
      !current.querySelector("input, select")
    ) {
      candidates.push(current);
    }
    current = current.parentElement;
  }

  const fullWidthHeader = [...candidates].reverse().find((candidate) => {
    const bounds = candidate.getBoundingClientRect();
    return (
      candidate.closest("#mainHeader") !== null &&
      viewWidth > 0 &&
      bounds.width >= viewWidth * 0.8 &&
      bounds.height <= 80
    );
  });
  return fullWidthHeader ?? candidates.at(-1) ?? element;
}

export function elementsWithOwnText(
  document: Document,
  pattern: RegExp,
): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>("span, div, p, strong, em"),
  ).filter((element) => {
    const ownText = Array.from(element.childNodes)
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? "")
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    return ownText.length > 0 && ownText.length <= 180 && pattern.test(ownText);
  });
}

export function findStandalonePromotionContainers(
  document: Document,
  pattern: RegExp,
): HTMLElement[] {
  return elementsWithOwnText(document, pattern).map((element) => {
    const label = textValue(element);
    let container = element;
    while (
      container.parentElement &&
      textValue(container.parentElement) === label &&
      !container.parentElement.matches("#rightContent, #mainHeader")
    ) {
      container = container.parentElement;
    }
    return container;
  });
}

export function interactiveElementsWithText(
  document: Document,
  pattern: RegExp,
): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>('button, [role="button"]'),
  ).filter((element) => pattern.test(textValue(element)));
}

export function primaryActionControls(document: Document): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>('button, [role="button"]'),
  ).filter(isPrimaryActionControl);
}

export function isPrimaryActionControl(element: HTMLElement): boolean {
  return (
    PRIMARY_ACTION_TEXT.test(textValue(element)) ||
    PRIMARY_ACTION_TEXT.test(ownText(element)) ||
    Array.from(
      element.querySelectorAll<HTMLElement>("span, div, p, strong, em"),
    ).some((label) => PRIMARY_ACTION_TEXT.test(ownText(label)))
  );
}

export function neutralCartText(value: string): string | undefined {
  if (!PROMOTIONAL_CART_TEXT.test(value)) return undefined;
  if (/加入購物車/.test(value)) return "加入購物車";
  if (/加入购物车/.test(value)) return "加入购物车";
  if (/\badd to bag\b/i.test(value)) return "Add to bag";
  if (/\badd to cart\b/i.test(value)) return "Add to cart";
  return undefined;
}

export function promotionalCartTextElement(
  control: HTMLElement,
): HTMLElement | undefined {
  return Array.from(
    control.querySelectorAll<HTMLElement>("span, div, p, strong, em"),
  ).find((element) => PROMOTIONAL_CART_TEXT.test(ownText(element))) ??
    (PROMOTIONAL_CART_TEXT.test(ownText(control)) ? control : undefined);
}

export function ownText(element: HTMLElement): string {
  return Array.from(element.childNodes)
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? "")
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

export function findRedundantPromotionalCartControls(
  document: Document,
): HTMLElement[] {
  const productPanel = document.querySelector<HTMLElement>("#rightContent");
  if (!productPanel) return [];

  const primaryControls = Array.from(
    productPanel.querySelectorAll<HTMLElement>('button, [role="button"]'),
  ).filter(
    (element) =>
      isVisibleUsableControl(element) &&
      (isPrimaryActionControl(element) ||
        CART_DESTINATION_TEXT.test(textValue(element))),
  );
  const upperPromotionalCards = new Set(findUpperPromotionalCartCards(document));

  return Array.from(
    productPanel.querySelectorAll<HTMLElement>('button, [role="button"]'),
  ).filter((element) => {
    if (
      !isVisibleUsableControl(element) ||
      !PROMOTIONAL_CART_TEXT.test(textValue(element))
    ) {
      return false;
    }

    return primaryControls.some(
      (control) =>
        control !== element &&
        !element.contains(control) &&
        !control.contains(element),
    ) && ![...upperPromotionalCards].some((card) => card.contains(element));
  });
}

export function findUpperPromotionalCartCards(document: Document): HTMLElement[] {
  const productPanel = document.querySelector<HTMLElement>("#rightContent");
  if (!productPanel) return [];

  const primaryControls = Array.from(
    productPanel.querySelectorAll<HTMLElement>('button, [role="button"]'),
  ).filter(
    (element) =>
      isVisibleUsableControl(element) && isPrimaryActionControl(element),
  );
  if (primaryControls.length === 0) return [];

  const cards = new Set<HTMLElement>();
  for (const heading of elementsWithOwnText(
    document,
    PROMOTIONAL_CARD_HEADING,
  )) {
    if (!productPanel.contains(heading)) continue;
    let current: HTMLElement | null = heading;
    let card: HTMLElement | undefined;
    while (current && current !== productPanel) {
      if (
        primaryControls.some((control) => current?.contains(control)) &&
        textValue(current).length <= 700
      ) {
        card = current;
      }
      current = current.parentElement;
    }
    if (card) cards.add(card);
  }
  return [...cards];
}

export function findUrgencyBadgeContainers(document: Document): HTMLElement[] {
  const badges = new Set<HTMLElement>();
  for (const label of elementsWithOwnText(document, URGENCY_BADGE_TEXT)) {
    let badge = label;
    let current = label.parentElement;
    for (let depth = 0; current && depth < 4; depth += 1) {
      if (
        current.matches("body, html, #rightContent, #mainHeader, main, [role='main']") ||
        current.hasAttribute(DEHYPE_ELEMENT_ID) ||
        textValue(current) !== textValue(label)
      ) {
        break;
      }
      badge = current;
      current = current.parentElement;
    }
    badges.add(badge);
  }
  return [...badges];
}


export function intersectsAny(
  element: HTMLElement,
  protectedElements: readonly HTMLElement[],
): boolean {
  return protectedElements.some(
    (protectedElement) =>
      element === protectedElement ||
      element.contains(protectedElement) ||
      protectedElement.contains(element),
  );
}

export function isUsableControl(element: HTMLElement): boolean {
  return (
    (!(element instanceof HTMLButtonElement) || !element.disabled) &&
    element.getAttribute("aria-disabled") !== "true"
  );
}

export function isVisibleUsableControl(element: HTMLElement): boolean {
  return isUsableControl(element) && isVisiblyRendered(element);
}

export function isVisiblyRendered(element: HTMLElement): boolean {
  if (element.hidden || element.closest("[hidden], [aria-hidden='true']")) {
    return false;
  }

  // A target hidden by Dehype must still count as visible for subsequent
  // adapter scans. Otherwise our own `display: none` makes the target vanish
  // from the result, the rebuilder restores it, and the next Temu mutation
  // suppresses it again.
  const dehypeSuppressed =
    element.closest<HTMLElement>("[data-dehype-suppressed]") !== null;

  const view = element.ownerDocument.defaultView;
  for (
    let current: HTMLElement | null = element;
    current;
    current = current.parentElement
  ) {
    const inlineStyle = current.style;
    if (
      inlineStyle.display === "none" ||
      inlineStyle.visibility === "hidden" ||
      inlineStyle.visibility === "collapse" ||
      (inlineStyle.opacity !== "" && Number(inlineStyle.opacity) === 0)
    ) {
      return false;
    }
    const style = dehypeSuppressed ? undefined : view?.getComputedStyle(current);
    if (
      style &&
      (style.display === "none" ||
        style.visibility === "hidden" ||
        style.visibility === "collapse" ||
        (style.opacity !== "" && Number(style.opacity) === 0))
    ) {
      return false;
    }
  }

  // At this point no native hidden state or inline style hides the control.
  // Dehype's stylesheet intentionally makes its own suppressed target have no
  // layout boxes, so geometry cannot be used to decide whether it remains a
  // usable commerce fallback on subsequent scans.
  if (dehypeSuppressed) return true;

  if (!view) return true;

  const bounds = element.getBoundingClientRect();
  if (
    element.getClientRects().length === 0 &&
    bounds.width === 0 &&
    bounds.height === 0
  ) {
    return /\bjsdom\b/i.test(view.navigator.userAgent);
  }
  return true;
}
