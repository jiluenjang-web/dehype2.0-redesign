import { temuLocalePrefix } from "../shared/temuUrl";
import { temuProductAdapter as productAdapter } from "../adapters/promotionPageAdapters";
import { TemuSearchAdapter } from "../adapters/temuSearchAdapter";
import type { PriceComparisonErrorResponse, PriceComparisonResult, ProductInfo } from "../shared/productInfo";
import {
  type ComparableProduct,
  parsePrice,
  selectRandomProducts,
  summarizePrices,
} from "../shared/priceComparison";
import { waitForCurrentProduct } from "./productExtraction";

/**
 * Temu same-site price comparison: the search API first, then the rendered
 * search page when the API is rate-limited. Search state survives the
 * navigation in `sessionStorage` and is removed once read.
 */
const searchAdapter = new TemuSearchAdapter();
const SEARCH_STATE_KEY = "dehype-price-search-state";

/** True while a rendered-search comparison started from a product page is pending. */
export function isTemuSearchPending(): boolean {
  return sessionStorage.getItem(SEARCH_STATE_KEY) !== null;
}

export function isTemuSearchPage(pageUrl: string): boolean {
  return searchAdapter.isSearchPage(pageUrl);
}

export async function searchTemu(keyword: string): Promise<unknown> {
  const pageUrl = new URL(window.location.href);
  const localePrefix = temuLocalePrefix(pageUrl.pathname);
  const pageSn = pageUrl.pathname.includes("search_result") ? 10009 : 10032;
  const response = await fetch(
    `${pageUrl.origin}${localePrefix}/api/poppy/v2/search_activation?scene=search_activation`,
    {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        scene: "search_activation",
        listId: crypto.randomUUID().replaceAll("-", ""),
        pageSn,
        moduleCustomReqMap: { "200256": { pageSize: 50, offset: 0 } },
        historical_words: [],
        query: keyword,
      }),
    },
  );
  const responseBody: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const apiError = isRecord(responseBody) && isRecord(responseBody.result)
      ? responseBody.result
      : responseBody;
    const errorCode = isRecord(responseBody) &&
      typeof responseBody.error_code === "number"
      ? `, error_code ${responseBody.error_code}`
      : "";
    const message = isRecord(apiError) && typeof apiError.message === "string"
      ? apiError.message
      : response.status === 429
        ? "Temu temporarily rate-limited this browser session. Try again later."
        : "Temu rejected the request.";
    throw new Error(`Temu Search API failed (${response.status}${errorCode}): ${message}`);
  }
  return responseBody;
}

export async function compareCurrentProduct(): Promise<PriceComparisonResult | PriceComparisonErrorResponse> {
  if (searchAdapter.isSearchPage(window.location.href)) return readDomSearchComparison();
  try {
    const productInfo = await waitForCurrentProduct(document);
    if (!productInfo) throw new Error("No supported Temu product was found on this page.");
    const keywordResponse: unknown = await chrome.runtime.sendMessage({
      type: "DEHYPE_GENERATE_SEARCH_KEYWORD",
      productName: productInfo.name.value,
    });
    if (!isKeywordResponse(keywordResponse)) {
      throw new Error(isErrorResponse(keywordResponse) ? keywordResponse.message : "The keyword service returned an invalid response.");
    }
    const rawResponse = await searchTemu(keywordResponse.searchKeyword);
    const products = extractComparableProducts(rawResponse);
    const selectedProducts = selectRandomProducts(products);
    const summary = summarizePrices(selectedProducts.map(({ price }) => price));
    if (!summary) throw new Error("Temu returned no products with valid prices.");
    return {
      type: "DEHYPE_PRICE_COMPARISON_RESULT",
      source: "api",
      productName: productInfo.name.value,
      searchKeyword: keywordResponse.searchKeyword,
      products: selectedProducts,
      ...summary,
    };
  } catch (error) {
    if (isRateLimitError(error)) {
      const productInfo = await waitForCurrentProduct(document);
      if (productInfo) {
        beginDomSearch(productInfo, await getSearchKeyword(productInfo.name.value));
        return {
          type: "DEHYPE_PRICE_COMPARISON_ERROR",
          message: "Temu API is rate-limited. Opening the Temu search page to compare rendered results.",
        };
      }
    }
    return {
      type: "DEHYPE_PRICE_COMPARISON_ERROR",
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

async function getSearchKeyword(productName: string): Promise<string> {
  const response: unknown = await chrome.runtime.sendMessage({
    type: "DEHYPE_GENERATE_SEARCH_KEYWORD",
    productName,
  });
  if (isKeywordResponse(response)) return response.searchKeyword;
  throw new Error(isErrorResponse(response) ? response.message : "The keyword service returned an invalid response.");
}

function beginDomSearch(productInfo: ProductInfo, keyword: string): void {
  sessionStorage.setItem(SEARCH_STATE_KEY, JSON.stringify({
    originalUrl: window.location.href,
    productName: productInfo.name.value,
    keyword,
  }));
  window.location.assign(searchAdapter.buildSearchUrl(keyword, window.location.href));
}

export async function resumeDomSearch(): Promise<void> {
  if (!searchAdapter.isSearchPage(window.location.href) || !sessionStorage.getItem(SEARCH_STATE_KEY)) return;
  await chrome.runtime.sendMessage(await readDomSearchComparison()).catch(() => undefined);
}

async function readDomSearchComparison(): Promise<PriceComparisonResult | PriceComparisonErrorResponse> {
  let state: { originalUrl?: string; productName?: string; keyword?: string } = {};
  try {
    state = JSON.parse(sessionStorage.getItem(SEARCH_STATE_KEY) ?? "{}") as typeof state;
  } catch {
    sessionStorage.removeItem(SEARCH_STATE_KEY);
  }
  const keyword = state.keyword ?? new URL(window.location.href).searchParams.get("search_key") ?? "Temu";
  const products = await waitForSearchProducts();
  const currentProductId = /-g-(\d+)\.html/i.exec(state.originalUrl ?? "")?.[1];
  const selectedProducts = selectRandomProducts(products.filter(({ productId }) => !currentProductId || productId !== currentProductId));
  const summary = summarizePrices(selectedProducts.map(({ price }) => price));
  if (!summary) return {
    type: "DEHYPE_PRICE_COMPARISON_ERROR",
    message: "Temu search page loaded, but no other products with readable prices were found.",
  };
  return {
    type: "DEHYPE_PRICE_COMPARISON_RESULT", source: "dom",
    productName: state.productName ?? keyword, searchKeyword: keyword, products: selectedProducts, ...summary,
  };
}

function waitForSearchProducts(): Promise<ComparableProduct[]> {
  const first = searchAdapter.extractProducts(document);
  if (first.length > 0) return Promise.resolve(first);
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => finish(searchAdapter.extractProducts(document)), 10_000);
    const observer = new MutationObserver(() => {
      const products = searchAdapter.extractProducts(document);
      if (products.length > 0) finish(products);
    });
    const finish = (products: ComparableProduct[]): void => {
      observer.disconnect();
      if (timer !== undefined) window.clearTimeout(timer);
      resolve(products);
    };
    observer.observe(document.documentElement, { childList: true, subtree: true });
  });
}

export function returnFromSearch(): void {
  const rawState = sessionStorage.getItem(SEARCH_STATE_KEY);
  sessionStorage.removeItem(SEARCH_STATE_KEY);
  if (!rawState) return;
  try {
    const state = JSON.parse(rawState) as { originalUrl?: string };
    if (typeof state.originalUrl === "string" && productAdapter.isSupportedPage(state.originalUrl)) {
      window.location.assign(state.originalUrl);
    }
  } catch {
    // Ignore malformed transient search state.
  }
}

function isRateLimitError(error: unknown): boolean {
  return error instanceof Error && /429|40002|rate-limited/i.test(error.message);
}

function extractComparableProducts(response: unknown) {
  const goodsList = isRecord(response) && isRecord(response.result) &&
    isRecord(response.result.data) && Array.isArray(response.result.data.goods_list)
    ? response.result.data.goods_list
    : [];
  return goodsList.flatMap((goods): ComparableProduct[] => {
    const product = parseComparableProduct(goods);
    return product ? [product] : [];
  });
}

function parseComparableProduct(goods: unknown): ComparableProduct | undefined {
  if (!isRecord(goods) || !isRecord(goods.price_info)) return undefined;
  const parsedPrice = parsePrice(goods.price_info.price_str);
  const name = typeof goods.goods_name === "string" ? goods.goods_name.trim() : "";
  if (!parsedPrice || !name) return undefined;
  return {
    ...parsedPrice,
    name,
    ...(typeof goods.goods_id === "string" ? { productId: goods.goods_id } : {}),
    ...(typeof goods.goods_url === "string" ? { productUrl: goods.goods_url } : {}),
  };
}

function isKeywordResponse(value: unknown): value is { searchKeyword: string } {
  return isRecord(value) && value.type === "DEHYPE_GENERATE_SEARCH_KEYWORD_RESULT" &&
    typeof value.searchKeyword === "string" && value.searchKeyword.length > 0;
}

function isErrorResponse(value: unknown): value is { message: string } {
  return isRecord(value) && value.type === "DEHYPE_PRICE_COMPARISON_ERROR" &&
    typeof value.message === "string";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

