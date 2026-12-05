import { isSupportedRetailOrigin, readPromotionPage, productPageRetailer, temuProductAdapter as productAdapter } from "../adapters/promotionPageAdapters";
import { findTaiwanNeutralRoot, findTaiwanNeutralizationTargets, readTaiwanProductCopy, usableTaiwanRewrite } from "../adapters/taiwanNeutralization";
import type { Retailer } from "../shared/retailers";
import { readEbayItemSpecifics } from "../adapters/usProductAdapter";
import { ebayDescriptionItem, EBAY_DESCRIPTION_REQUEST, isEbayDescriptionLines, isEbayDescriptionOperation, type EbayDescriptionOperation } from "../shared/ebayDescription";
import { listenForEbayDescription } from "./ebayDescriptionFrame";
import { AUDIT_REQUEST, type AuditSnapshot } from "../shared/promotionAudit";
import { TAIWAN_NEED_MATCH_GET, type TaiwanNeedMatchView } from "../shared/taiwanNeedMatch";
import { readTaiwanSearchProducts } from "../adapters/taiwanSearchAdapter";
import { isTaiwanPriceSearchReadRequest, readTaiwanSearchLocation, summarizeTaiwanPriceSearch, taiwanSearchFallbackKeyword, taiwanSearchKeyword, taiwanSearchProductLink, TAIWAN_PRICE_SEARCH_PLAN, TAIWAN_PRICE_SEARCH_READ, type TaiwanPriceSearchPlan, type TaiwanPriceSearchReadResponse } from "../shared/taiwanPriceSearch";
import {
  applyInlineRebuild,
  type InlineRebuildHandle,
} from "./inlineRebuilder";
import type {
  ContentScriptErrorResponse,
  GetPageStateResponse,
  NeutralizeProductValuesResponse,
  ProductInfo,
  ProductInfoValueOnly,
  RebuildCurrentProductResponse,
  RestoreCurrentProductResponse,
  PriceComparisonErrorResponse,
  PriceComparisonResult,
} from "../shared/productInfo";
import {
  isContentScriptRequest,
  isNeutralizeProductInfoErrorResponse,
  isNeutralizeProductValuesResponse,
  mergeNeutralizedValuesIntoProductInfo,
  toValueOnlyProductInfo,
} from "../shared/productInfo";
import { parseMarketplacePrice } from "../shared/priceComparison";
import { DecisionReplayRecorder } from "./decisionReplayRecorder";
import { createTaiwanReplayAdapter } from "../adapters/taiwanReplayAdapter";

import { waitForCurrentProduct } from "./productExtraction";
import { compareCurrentProduct, isTemuSearchPending, resumeDomSearch, returnFromSearch } from "./temuPriceSearch";
import { configureNeedMatchAutomation, startNeedMatchAutomation, taiwanNeedMatchViewFor } from "./needMatchAutomation";

export { extractCurrentProduct, waitForCurrentProduct } from "./productExtraction";
export { searchTemu } from "./temuPriceSearch";
export { analyzeCurrentProductNeedMatch } from "./needMatchAutomation";

type ContentResponse =
  | { type: typeof AUDIT_REQUEST; snapshot: AuditSnapshot | null; message?: string }
  | { type: typeof TAIWAN_NEED_MATCH_GET; view: TaiwanNeedMatchView | null }
  | RebuildCurrentProductResponse
  | RestoreCurrentProductResponse
  | GetPageStateResponse
  | ContentScriptErrorResponse
  | PriceComparisonResult
  | TaiwanPriceSearchPlan
  | TaiwanPriceSearchReadResponse
  | PriceComparisonErrorResponse;

let activeRebuild: InlineRebuildHandle | undefined;
let activeResponse: RebuildCurrentProductResponse | undefined;
let ebayDescriptionRestoreToken: string | undefined;
let ebaySpecificsSummary: HTMLElement | undefined;
let stopNavigationMonitor: (() => void) | undefined;
let activeRebuildUrl: string | undefined;
let taiwanOriginalCopy: { name: string; description: string | undefined } | undefined;

configureNeedMatchAutomation({
  onNavigation: () => restoreCurrentProduct(),
  originalCopy: () => taiwanOriginalCopy,
});



export async function rebuildCurrentProduct(useAiForTaiwanRetail = false): Promise<ContentResponse> {
  if (activeRebuildUrl !== undefined && activeRebuildUrl !== window.location.href) restoreCurrentProduct();
  if (activeResponse && activeRebuild?.targetsAreConnected()) return activeResponse;
  if (activeRebuild) restoreCurrentProduct();

  const retailer = productPageRetailer(window.location.href);
  if (retailer) return rebuildTaiwanProduct(retailer, useAiForTaiwanRetail);

  const productInfo = await waitForCurrentProduct(document);
  if (!productInfo) {
    return errorResponse(
      "rebuild",
      "Open a supported Temu product detail page and try again.",
    );
  }

  let pendingRebuild: InlineRebuildHandle | undefined;
  try {
    const neutralized = await requestNeutralizedValues(
      toValueOnlyProductInfo(productInfo),
    );
    const neutralizedProductInfo = mergeNeutralizedValuesIntoProductInfo(
      productInfo,
      neutralized.productValues,
    );
    const neutralLayoutRoot = productAdapter.findNeutralLayoutRoot(document);
    const rebuildOptions = {
      source: neutralized.source,
      findNeutralizationTargets: () =>
        productAdapter.findNeutralizationTargets(document),
      onRestore: restoreCurrentProduct,
      ...(neutralLayoutRoot ? { neutralLayoutRoot } : {}),
      ...(neutralized.fallbackReason
        ? { fallbackReason: neutralized.fallbackReason }
        : {}),
    };
    const rebuild = applyInlineRebuild(
      document,
      neutralizedProductInfo,
      rebuildOptions,
    );
    pendingRebuild = rebuild;

    if (rebuild.appliedFields.length === 0) {
      rebuild.restore();
      return errorResponse(
        "rebuild",
        "Product values were analyzed, but no visible Temu product fields could be rebuilt.",
      );
    }

    const response: RebuildCurrentProductResponse = {
      type: "DEHYPE_REBUILD_CURRENT_PRODUCT_RESULT",
      productInfo: neutralizedProductInfo,
      source: neutralized.source,
      appliedFields: rebuild.appliedFields,
      suppressedElementCount: rebuild.suppressedElementCount,
      deemphasizedElementCount: rebuild.deemphasizedElementCount,
    };
    if (neutralized.fallbackReason) {
      response.fallbackReason = neutralized.fallbackReason;
    }
    activeRebuild = rebuild;
    activeResponse = response;
    startNavigationMonitor(window.location.href);
    pendingRebuild = undefined;
    return response;
  } catch (error) {
    pendingRebuild?.restore();
    return errorResponse(
      "rebuild",
      error instanceof Error ? error.message : String(error),
    );
  }
}

export function restoreCurrentProduct(): RestoreCurrentProductResponse {
  activeRebuild?.restore();
  activeRebuild = undefined;
  activeResponse = undefined;
  taiwanOriginalCopy = undefined;
  ebaySpecificsSummary?.remove();
  ebaySpecificsSummary = undefined;
  void restoreEbayDescription();
  activeRebuildUrl = undefined;
  stopNavigationMonitor?.();
  stopNavigationMonitor = undefined;
  return { type: "DEHYPE_RESTORE_CURRENT_PRODUCT_RESULT" };
}

function restoreEbayDescription(): Promise<unknown> | undefined {
  const token = ebayDescriptionRestoreToken;
  ebayDescriptionRestoreToken = undefined;
  return token ? requestEbayDescription({ action: "restore", token }) : undefined;
}

async function rebuildTaiwanProduct(retailer: Retailer, useAi: boolean): Promise<ContentResponse> {
  const pageUrl = window.location.href;
  const surface = findTaiwanNeutralRoot(document, retailer);
  if (!surface) return errorResponse("rebuild", "商品頁尚未載入，請重新整理後再試。");
  let rebuild: InlineRebuildHandle | undefined;
  let frameRestoreToken: string | undefined;
  let summary: HTMLElement | undefined;
  try {
    const snapshot = readPromotionPage(document, pageUrl);
    const visibleCopy = useAi || retailer === "ebay" ? readTaiwanProductCopy(surface, retailer) : [];
    const copy = useAi ? visibleCopy : [];
    const hasDescription = visibleCopy.some(({ field }) => field === "description");
    const frame = useAi && retailer === "ebay" && !hasDescription
      ? await readEbayDescriptionCopy(surface, pageUrl) : undefined;
    let modelValues: ProductInfoValueOnly = {};
    let fallbackReason: string | undefined;
    if (copy.length > 0 || frame) {
      try {
        const values = Object.fromEntries(copy.map(({ field, value }) => [field, value]));
        if (frame) values.description = frame.lines.join("\n");
        const neutralized = await requestNeutralizedValues(values);
        if (neutralized.source === "model") modelValues = neutralized.productValues;
      } catch {
        // The local pass is still available if the provider request fails.
      }
      if (window.location.href !== pageUrl || !surface.isConnected) {
        return errorResponse("rebuild", "商品頁已變更，請在目前的商品頁重新操作。");
      }
      if (activeResponse && activeRebuild?.targetsAreConnected()) return activeResponse;
    }
    const copyRewrites = copy.flatMap(({ field, parts }) => {
      const lines = modelValues[field]?.trim().split(/\r?\n/);
      if (lines?.length !== parts.length || parts.some(({ node, original }) => !surface.contains(node) || node.data !== original)) return [];
      return parts.flatMap((part, index) => {
        const value = usableTaiwanRewrite(part.value, lines[index], retailer);
        return value ? [{ ...part, field, value }] : [];
      });
    });
    let frameDescription: string | undefined;
    const frameLines = frame && modelValues.description?.trim().split(/\r?\n/);
    if (frame && isEbayDescriptionLines(frameLines) && frame.lines.length === frameLines.length) {
      const result = await requestEbayDescription({ action: "apply", token: frame.token, lines: frameLines });
      if (isRecord(result) && isEbayDescriptionLines(result.lines)) {
        frameRestoreToken = frame.token;
        frameDescription = result.lines.join("\n");
      }
      if (window.location.href !== pageUrl || !surface.isConnected) {
        throw new Error("商品頁已變更，請在目前的商品頁重新操作。");
      }
    }
    const source = copyRewrites.length > 0 || frameDescription ? "model" : "structural";
    if (useAi && source === "structural") fallbackReason = "AI did not supply applicable changes to this product’s text.";
    rebuild = applyInlineRebuild(document, undefined, {
      source,
      copyRewrites,
      findNeutralizationTargets: () => findTaiwanNeutralizationTargets(surface, retailer),
      preservedProductSurface: surface,
      onRestore: restoreCurrentProduct,
    });
    const specifics = retailer === "ebay" && !hasDescription && !frame ? readEbayItemSpecifics(surface) : undefined;
    if (specifics) summary = addEbaySpecificsSummary(surface, specifics);
    const description = frameDescription ?? (summary ? specifics : undefined);
    const appliedFields = description ? [...rebuild.appliedFields, "description" as const] : rebuild.appliedFields;
    if (rebuild.suppressedElementCount === 0 && rebuild.rewrittenElementCount === 0 && rebuild.deemphasizedElementCount === 0 && appliedFields.length === 0) {
      rebuild.restore();
      return errorResponse("rebuild", useAi ? "沒有可套用的 AI 文案改寫，也沒有辨識到可安全隱藏的促購區塊。" : "這個商品頁沒有辨識到可安全隱藏的促購區塊。");
    }
    const productInfo: ProductInfo = { name: { id: "dehype-preserved-product-name", value: snapshot.product } };
    if (description) productInfo.description = { id: "dehype-product-description", value: description };
    for (const { field, parts } of copy) {
      if (rebuild.appliedFields.includes(field)) {
        productInfo[field] = { id: `dehype-product-${field}`, value: parts.map(({ node }) => node.data.trim()).join("\n") };
      }
    }
    const response: RebuildCurrentProductResponse = {
      type: "DEHYPE_REBUILD_CURRENT_PRODUCT_RESULT",
      productInfo,
      source,
      appliedFields,
      suppressedElementCount: rebuild.suppressedElementCount,
      deemphasizedElementCount: rebuild.deemphasizedElementCount,
      ...(rebuild.rewrittenElementCount > 0 && { rewrittenElementCount: rebuild.rewrittenElementCount }),
      ...(fallbackReason && { fallbackReason }),
    };
    activeRebuild = rebuild;
    activeResponse = response;
    ebayDescriptionRestoreToken = frameRestoreToken;
    ebaySpecificsSummary = summary;
    if (rebuild.appliedFields.length > 0) {
      taiwanOriginalCopy = { name: snapshot.product, description: copy.find(({ field }) => field === "description")?.value };
    }
    startNavigationMonitor(pageUrl, surface);
    return response;
  } catch (error) {
    rebuild?.restore();
    summary?.remove();
    if (frameRestoreToken) void requestEbayDescription({ action: "restore", token: frameRestoreToken });
    return errorResponse("rebuild", error instanceof Error ? error.message : String(error));
  }
}

function addEbaySpecificsSummary(surface: HTMLElement, specifics: string): HTMLElement | undefined {
  const title = surface.querySelector('.x-item-title, h1.x-item-title__mainTitle');
  if (!title) return undefined;
  const summary = document.createElement("section");
  summary.setAttribute("data-dehype-listing-summary", "");
  const heading = document.createElement("h2");
  heading.textContent = "Product details from item specifics";
  const list = document.createElement("ul");
  for (const fact of specifics.split("\n")) {
    const item = document.createElement("li");
    item.textContent = fact;
    list.append(item);
  }
  summary.append(heading, list);
  title.after(summary);
  return summary;
}

async function readEbayDescriptionCopy(surface: HTMLElement, pageUrl: string): Promise<{ token: string; lines: string[] } | undefined> {
  const frame = surface.querySelector<HTMLIFrameElement>('iframe#desc_ifr');
  const itemId = frame && ebayDescriptionItem(frame.src);
  if (!itemId || itemId !== taiwanSearchProductLink("ebay", pageUrl)?.productId) return undefined;
  let result = await requestEbayDescription({ action: "scan" });
  // The description frame can be present before its content script starts.
  for (let attempt = 0; attempt < 3 && (result === undefined || (isRecord(result) && result.unavailable === true)); attempt += 1) {
    await new Promise<void>((resolve) => window.setTimeout(resolve, 250));
    if (window.location.href !== pageUrl || !frame.isConnected) return undefined;
    result = await requestEbayDescription({ action: "scan" });
  }
  if (isRecord(result) && typeof result.token === "string" && isEbayDescriptionOperation({ action: "restore", token: result.token }) &&
    isEbayDescriptionLines(result.lines)) return { token: result.token, lines: result.lines };
  return undefined;
}

async function requestEbayDescription(operation: EbayDescriptionOperation): Promise<unknown> {
  return chrome.runtime.sendMessage({ type: EBAY_DESCRIPTION_REQUEST, operation }).catch(() => undefined);
}




export function handleContentMessage(
  message: unknown,
  sendResponse: (response: ContentResponse) => void,
): boolean {
  if (activeRebuildUrl !== undefined && activeRebuildUrl !== window.location.href) restoreCurrentProduct();
  if (isTaiwanPriceSearchReadRequest(message)) {
    const location = readTaiwanSearchLocation(window.location.href);
    if (location?.retailer !== message.retailer || location.keyword !== message.keyword) return false;
    sendResponse({ type: TAIWAN_PRICE_SEARCH_READ, products: readTaiwanSearchProducts(document, location.retailer) });
    return false;
  }
  if (typeof message === "object" && message !== null && "type" in message && message.type === TAIWAN_NEED_MATCH_GET) {
    sendResponse({ type: TAIWAN_NEED_MATCH_GET, view: taiwanNeedMatchViewFor(window.location.href) });
    return false;
  }
  if (typeof message === "object" && message !== null && "type" in message && message.type === AUDIT_REQUEST) {
    try {
      if (activeRebuild?.targetsAreConnected()) throw new Error("Restore the original page before checking promotion wording.");
      sendResponse({ type: AUDIT_REQUEST, snapshot: readPromotionPage(document, window.location.href) });
    } catch (error) {
      sendResponse({ type: AUDIT_REQUEST, snapshot: null, message: error instanceof Error ? error.message : "Unable to read page offers." });
    }
    return false;
  }
  if (!isContentScriptRequest(message)) return false;

  if (message.type === "DEHYPE_GET_PAGE_STATE") {
    const retailer = productPageRetailer(window.location.href);
    const localNeutralization = Boolean(retailer);
    sendResponse({
      type: "DEHYPE_PAGE_STATE_RESULT",
      neutralized: Boolean(activeResponse && activeRebuild?.targetsAreConnected()),
      priceComparisonActive: !isSupportedRetailOrigin(window.location.href) && isTemuSearchPending(),
      supportedProduct: localNeutralization || productAdapter.isSupportedPage(window.location.href),
      priceComparisonSupported: localNeutralization || Boolean(readTaiwanSearchLocation(window.location.href)) || productAdapter.isSupportedPage(window.location.href),
      ...(localNeutralization && { localNeutralization }),
      ...(retailer && { retailer }),
    });
    return false;
  }
  if (message.type === "DEHYPE_RESTORE_CURRENT_PRODUCT") {
    const frameRestore = restoreEbayDescription();
    const restored = restoreCurrentProduct();
    if (frameRestore) {
      void frameRestore.then(() => sendResponse(restored));
      return true;
    }
    sendResponse(restored);
    return false;
  }

  if (message.type === "DEHYPE_REBUILD_CURRENT_PRODUCT") {
    void rebuildCurrentProduct(message.useAiForTaiwanRetail).then(sendResponse);
    return true;
  }
  if (isSupportedRetailOrigin(window.location.href)) {
    if (message.type === "DEHYPE_PRICE_COMPARISON") sendResponse(compareTaiwanPage(window.location.href));
    else sendResponse({ type: "DEHYPE_PRICE_COMPARISON_ERROR", message: "Original product page was kept open." });
    return false;
  }
  if (message.type === "DEHYPE_RETURN_FROM_SEARCH") {
    returnFromSearch();
    sendResponse({ type: "DEHYPE_PRICE_COMPARISON_ERROR", message: "Returning to the original product page." });
    return false;
  }

  if (message.type === "DEHYPE_PRICE_COMPARISON") {
    void compareCurrentProduct().then(sendResponse);
    return true;
  }

  return false;
}

function compareTaiwanPage(pageUrl: string): PriceComparisonResult | PriceComparisonErrorResponse | TaiwanPriceSearchPlan {
  try {
    const search = readTaiwanSearchLocation(pageUrl);
    if (search) {
      const products = readTaiwanSearchProducts(document, search.retailer);
      const result = summarizeTaiwanPriceSearch(search.retailer, search.keyword, search.keyword, products);
      if (!result) throw new Error("這個搜尋頁目前沒有可比對的單一標價。商品載入後可再試一次。");
      return result;
    }
    const retailer = productPageRetailer(pageUrl);
    const link = retailer && taiwanSearchProductLink(retailer, pageUrl);
    if (!retailer || !link) throw new Error("請先開啟支援的商品頁。");
    const snapshot = readPromotionPage(document, pageUrl, false);
    const productName = taiwanOriginalCopy?.name ?? snapshot.product;
    const searchKeyword = taiwanSearchKeyword(productName);
    if (!/[\p{L}\p{N}]/u.test(searchKeyword)) throw new Error("這個商品的名稱無法產生搜尋關鍵字。");
    const fallbackKeyword = taiwanSearchFallbackKeyword(productName, searchKeyword);
    const currency = snapshot.currentPrice ? parseMarketplacePrice(snapshot.currentPrice)?.currency : undefined;
    return { type: TAIWAN_PRICE_SEARCH_PLAN, retailer, productId: link.productId, productName, searchKeyword,
      ...(currency && { currency }),
      ...(fallbackKeyword && { fallbackKeyword }) };
  } catch (error) {
    return { type: "DEHYPE_PRICE_COMPARISON_ERROR", message: error instanceof Error ? error.message : String(error) };
  }
}














function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}


async function requestNeutralizedValues(
  productValues: ProductInfoValueOnly,
): Promise<NeutralizeProductValuesResponse> {
  const response: unknown = await chrome.runtime.sendMessage({
    type: "DEHYPE_NEUTRALIZE_VALUES",
    productValues,
  });

  if (isNeutralizeProductValuesResponse(response)) return response;
  if (isNeutralizeProductInfoErrorResponse(response)) {
    throw new Error(response.message);
  }
  throw new Error("The analysis service returned an invalid response.");
}

function startNavigationMonitor(pageUrl: string, surface?: HTMLElement): void {
  stopNavigationMonitor?.();
  activeRebuildUrl = pageUrl;
  const checkUrl = (): void => {
    if (
      window.location.href !== pageUrl ||
      !activeRebuild?.targetsAreConnected()
    ) {
      restoreCurrentProduct();
      return;
    }
    if (!surface) activeRebuild.neutralizeNewElements();
  };
  const observer = new MutationObserver(checkUrl);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  let pendingScan: number | undefined;
  const surfaceObserver = surface ? new MutationObserver(() => {
    if (pendingScan !== undefined) return;
    pendingScan = window.setTimeout(() => {
      pendingScan = undefined;
      checkUrl();
      activeRebuild?.neutralizeNewElements();
    }, 50);
  }) : undefined;
  if (surface && surfaceObserver) {
    surfaceObserver.observe(surface, {
      childList: true, subtree: true, characterData: true, attributes: true,
      attributeFilter: ["class", "hidden", "aria-hidden", "aria-label", "data-testid", "data-regression"],
    });
  }
  window.addEventListener("popstate", checkUrl);
  window.addEventListener("hashchange", checkUrl);
  stopNavigationMonitor = () => {
    observer.disconnect();
    surfaceObserver?.disconnect();
    if (pendingScan !== undefined) window.clearTimeout(pendingScan);
    window.removeEventListener("popstate", checkUrl);
    window.removeEventListener("hashchange", checkUrl);
  };
}







function errorResponse(
  operation: "rebuild" | "restore",
  message: string,
): ContentScriptErrorResponse {
  return { type: "DEHYPE_CONTENT_SCRIPT_ERROR", operation, message };
}

const ebayFrameId = window.top !== window ? ebayDescriptionItem(window.location.href) : undefined;
if (ebayFrameId && typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
  listenForEbayDescription(ebayFrameId);
} else if (
  typeof chrome !== "undefined" &&
  chrome.runtime?.onMessage &&
  !window.__dehypeContentScriptInitialized
) {
  window.__dehypeContentScriptInitialized = true;
  const url = window.location.href;
  const taiwan = isSupportedRetailOrigin(url);
  const retailer = productPageRetailer(url) ?? readTaiwanSearchLocation(url)?.retailer;
  const recorder = retailer
    ? new DecisionReplayRecorder({ document, adapter: createTaiwanReplayAdapter(retailer) })
    : !taiwan ? new DecisionReplayRecorder({ document, adapter: productAdapter }) : undefined;
  chrome.runtime.onMessage.addListener(
    (message: unknown, _sender, sendResponse): boolean => {
      if (
        recorder && typeof message === "object" &&
        message !== null &&
        "type" in message &&
        message.type === "DEHYPE_REPLAY_STOP_VIEW"
      ) {
        const leftAt =
          "leftAt" in message && typeof message.leftAt === "number"
            ? message.leftAt
            : undefined;
        const eventId = "eventId" in message && typeof message.eventId === "string" ? message.eventId : undefined;
        recorder.stopActiveView(leftAt, eventId);
        sendResponse({ type: "DEHYPE_REPLAY_STOP_VIEW_RESULT" });
        return false;
      }
      return handleContentMessage(message, sendResponse);
    },
  );
  if (recorder) {
    window.__dehypeStopDecisionReplayRecorder?.();
    recorder.start();
    window.__dehypeStopDecisionReplayRecorder = () =>
      recorder.stop();
  }
  if (!taiwan) void resumeDomSearch();
  if (!taiwan || retailer) startNeedMatchAutomation();
}

declare global {
  interface Window {
    __dehypeContentScriptInitialized?: boolean;
    __dehypeNeedMatchHistoryPatched?: boolean;
    __dehypeSkipInitialNeedMatch?: boolean;
    __dehypeStopNeedMatchAutomation?: () => void;
    __dehypeStopDecisionReplayRecorder?: () => void;
  }
}
