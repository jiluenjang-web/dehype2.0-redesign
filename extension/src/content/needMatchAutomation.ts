import { isSupportedRetailOrigin, readPromotionPage, productPageRetailer } from "../adapters/promotionPageAdapters";
import { findTaiwanNeutralRoot, readTaiwanProductCopy } from "../adapters/taiwanNeutralization";
import { readEbayItemSpecifics } from "../adapters/usProductAdapter";
import { AI_SETTINGS_KEY } from "../shared/aiSettings";
import { validateNeedMatchResult } from "../shared/needMatch";
import type { ProductInfoValueOnly } from "../shared/productInfo";
import { toValueOnlyProductInfo } from "../shared/productInfo";
import type { AuditSnapshot } from "../shared/promotionAudit";
import { isUsRetailer, type Retailer } from "../shared/retailers";
import { applyTaiwanNeedMatchModel, evaluateTaiwanNeedMatch, TAIWAN_NEED_MATCH_AI, TAIWAN_NEED_MATCH_UPDATED, type TaiwanNeedMatchView } from "../shared/taiwanNeedMatch";
import { loadUserNeed, USER_NEED_STORAGE_KEY, type UserNeed } from "../shared/userNeed";
import { waitForCurrentProduct, type WaitOptions } from "./productExtraction";

/**
 * Automatic Need Match on supported product pages. Temu sends product values
 * to the service worker; the other retailers are judged on-device first and
 * optionally refined by the configured model.
 */
const NEED_MATCH_TRIGGER_DEBOUNCE_MS = 250;

export interface NeedMatchAutomationHooks {
  /** Called when the page URL changes so an active rebuild can be restored. */
  onNavigation: () => void;
  /** Original product copy captured before a neutral rewrite, if any. */
  originalCopy: () => { name: string; description: string | undefined } | undefined;
}

let hooks: NeedMatchAutomationHooks = { onNavigation: () => {}, originalCopy: () => undefined };
let pendingNeedMatchTimer: number | undefined;
let lastNeedMatchSignature = "";
let taiwanNeedMatch: { pageUrl: string; signature: string; view: TaiwanNeedMatchView } | undefined;
let taiwanNeedMatchRevision = 0;
let lastObservedUrl =
  typeof window !== "undefined" ? window.location.href : "";

export function configureNeedMatchAutomation(next: NeedMatchAutomationHooks): void {
  hooks = next;
}

/** The latest on-device or model-refined result for the current page. */
export function taiwanNeedMatchViewFor(pageUrl: string): TaiwanNeedMatchView | null {
  return taiwanNeedMatch?.pageUrl === pageUrl ? taiwanNeedMatch.view : null;
}

export async function analyzeCurrentProductNeedMatch(
  options: WaitOptions = {},
): Promise<boolean> {
  const pageUrl = window.location.href;
  const retailer = productPageRetailer(pageUrl);
  if (retailer) return analyzeTaiwanProductNeedMatch(pageUrl, retailer);
  const userNeed = await loadCurrentUserNeed();
  if (!userNeed) return false;

  const productInfo = await waitForCurrentProduct(document, options);
  if (!productInfo) return false;

  const productValues = toValueOnlyProductInfo(productInfo);
  const signature = needMatchSignature(
    window.location.href,
    productValues,
    userNeed,
  );
  if (signature === lastNeedMatchSignature) return false;

  lastNeedMatchSignature = signature;
  await chrome.runtime.sendMessage({
    type: "DEHYPE_ANALYZE_NEED_MATCH_VALUES",
    productValues,
  });
  return true;
}

async function analyzeTaiwanProductNeedMatch(pageUrl: string, retailer: Retailer): Promise<boolean> {
  const revision = taiwanNeedMatchRevision;
  const need = await loadCurrentUserNeed();
  if (revision !== taiwanNeedMatchRevision || pageUrl !== window.location.href) return false;
  const surface = findTaiwanNeutralRoot(document, retailer);
  let snapshot: AuditSnapshot | undefined;
  if (surface && need) {
    try { snapshot = readPromotionPage(document, pageUrl, false); } catch { /* The product may still be loading. */ }
  }
  if (!surface || !snapshot || !need) {
    if (taiwanNeedMatch) {
      taiwanNeedMatch = undefined;
      notifyTaiwanNeedMatchUpdated();
    }
    return false;
  }
  const name = (hooks.originalCopy()?.name ?? snapshot.product).slice(0, 300);
  const copy = hooks.originalCopy()?.description ?? readTaiwanProductCopy(surface, retailer).find(({ field }) => field === "description")?.value;
  const description = retailer === "ebay" ? [copy, readEbayItemSpecifics(surface)].filter(Boolean).join("\n").slice(0, 600) : copy;
  const variant = snapshot.variant?.slice(0, 160);
  const facts = { name, price: snapshot.preview?.price ?? snapshot.currentPrice, variant, description, marketplace: isUsRetailer(retailer) };
  const signature = JSON.stringify({ pageUrl, facts, need });
  if (taiwanNeedMatch?.signature === signature) return false;
  const result = evaluateTaiwanNeedMatch(facts, need);
  const exchange = isUsRetailer(retailer) && facts.price
    ? { price: facts.price, pageUrl, ...(variant && { variant }) } : undefined;
  const view: TaiwanNeedMatchView = { result, source: "local", ...(exchange && { exchange }) };
  const entry = { pageUrl, signature, view };
  taiwanNeedMatch = entry;
  notifyTaiwanNeedMatchUpdated();
  if (need.mustHave.length + need.niceToHave.length + need.exclude.length > 0) {
    try {
      const response: unknown = await chrome.runtime.sendMessage({
        type: TAIWAN_NEED_MATCH_AI, name,
        description: [variant && `目前選擇的規格：${variant}`, description].filter(Boolean).join("\n"),
      });
      if (!response || taiwanNeedMatch !== entry || revision !== taiwanNeedMatchRevision || pageUrl !== window.location.href) return true;
      const model = validateNeedMatchResult(response);
      entry.view = { ...view, source: "model", result: applyTaiwanNeedMatchModel(result, model) };
      notifyTaiwanNeedMatchUpdated();
    } catch {
      // The on-device result is already available if the provider fails.
    }
  }
  return true;
}

function notifyTaiwanNeedMatchUpdated(): void {
  void chrome.runtime.sendMessage({ type: TAIWAN_NEED_MATCH_UPDATED }).catch(() => {
    // The side panel may be closed.
  });
}

export function startNeedMatchAutomation(): void {
  if (!chrome.storage?.local || !chrome.storage.onChanged) return;

  window.__dehypeStopNeedMatchAutomation?.();
  const taiwan = isSupportedRetailOrigin(window.location.href);

  const storageListener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ): void => {
    if (areaName !== "local") return;
    if (taiwan && (AI_SETTINGS_KEY in changes || USER_NEED_STORAGE_KEY in changes)) {
      taiwanNeedMatchRevision += 1;
      taiwanNeedMatch = undefined;
      notifyTaiwanNeedMatchUpdated();
      scheduleNeedMatchAnalysis();
      return;
    }
    if (!(USER_NEED_STORAGE_KEY in changes)) return;

    if (changes[USER_NEED_STORAGE_KEY]?.newValue === undefined) {
      lastNeedMatchSignature = "";
      return;
    }

    scheduleNeedMatchAnalysis();
  };
  chrome.storage.onChanged.addListener(storageListener);

  patchHistoryNavigation();
  window.addEventListener("popstate", handlePossibleProductNavigation);
  window.addEventListener("hashchange", handlePossibleProductNavigation);
  const trackRetailChange = (): void => {
    if (pendingNeedMatchTimer === undefined && productPageRetailer(window.location.href)) scheduleNeedMatchAnalysis();
  };
  const observer = new MutationObserver((records) => {
    handlePossibleProductNavigation();
    if (!taiwan || pendingNeedMatchTimer !== undefined) return;
    const retailer = productPageRetailer(window.location.href);
    const surface = retailer && findTaiwanNeutralRoot(document, retailer);
    if (!taiwanNeedMatch || !surface || records.some(({ target, addedNodes }) =>
      surface.contains(target) || Array.from(addedNodes).some((node) => node.contains(surface)))) trackRetailChange();
  });
  observer.observe(document.documentElement, {
    childList: true, subtree: true,
    ...(taiwan && { characterData: true, attributes: true, attributeFilter: ["aria-checked", "aria-pressed", "aria-selected", "class", "hidden"] }),
  });
  if (taiwan) document.addEventListener("change", trackRetailChange);
  window.__dehypeStopNeedMatchAutomation = () => {
    if (pendingNeedMatchTimer !== undefined) {
      window.clearTimeout(pendingNeedMatchTimer);
      pendingNeedMatchTimer = undefined;
    }
    observer.disconnect();
    if (taiwan) document.removeEventListener("change", trackRetailChange);
    window.removeEventListener("popstate", handlePossibleProductNavigation);
    window.removeEventListener("hashchange", handlePossibleProductNavigation);
    if (typeof chrome !== "undefined") {
      chrome.storage?.onChanged?.removeListener?.(storageListener);
    }
  };

  if (window.__dehypeSkipInitialNeedMatch && !taiwan) {
    window.__dehypeSkipInitialNeedMatch = false;
  } else {
    scheduleNeedMatchAnalysis();
  }
}

function scheduleNeedMatchAnalysis(): void {
  if (pendingNeedMatchTimer !== undefined) {
    window.clearTimeout(pendingNeedMatchTimer);
  }

  pendingNeedMatchTimer = window.setTimeout(() => {
    pendingNeedMatchTimer = undefined;
    void analyzeCurrentProductNeedMatch().catch(() => {
      // Background stores user-visible Need Match failures when analysis starts.
    });
  }, NEED_MATCH_TRIGGER_DEBOUNCE_MS);
}

function handlePossibleProductNavigation(): void {
  if (typeof window === "undefined") return;
  if (window.location.href === lastObservedUrl) return;
  lastObservedUrl = window.location.href;
  hooks.onNavigation();
  if (taiwanNeedMatch) {
    taiwanNeedMatch = undefined;
    notifyTaiwanNeedMatchUpdated();
  }
  scheduleNeedMatchAnalysis();
}

function patchHistoryNavigation(): void {
  if (window.__dehypeNeedMatchHistoryPatched) return;
  window.__dehypeNeedMatchHistoryPatched = true;

  const originalPushState = history.pushState;
  history.pushState = function pushState(
    this: History,
    data: unknown,
    unused: string,
    url?: string | URL | null,
  ): void {
    originalPushState.apply(this, [data, unused, url]);
    handlePossibleProductNavigation();
  };

  const originalReplaceState = history.replaceState;
  history.replaceState = function replaceState(
    this: History,
    data: unknown,
    unused: string,
    url?: string | URL | null,
  ): void {
    originalReplaceState.apply(this, [data, unused, url]);
    handlePossibleProductNavigation();
  };
}

async function loadCurrentUserNeed(): Promise<UserNeed | null> {
  try {
    return await loadUserNeed(chrome.storage.local);
  } catch {
    return null;
  }
}

function needMatchSignature(
  pageUrl: string,
  productValues: ProductInfoValueOnly,
  userNeed: UserNeed,
): string {
  return JSON.stringify({ pageUrl, productValues, userNeed });
}
