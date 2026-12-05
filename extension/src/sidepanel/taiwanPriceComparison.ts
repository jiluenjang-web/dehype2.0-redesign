import type { PriceComparisonResult } from "../shared/productInfo";
import { summarizeTaiwanPriceSearch, taiwanSearchUrl, TAIWAN_PRICE_SEARCH_READ, type TaiwanPriceSearchPlan } from "../shared/taiwanPriceSearch";

type SearchTabs = Pick<typeof chrome.tabs, "create" | "sendMessage" | "remove">;
type SearchWindows = Pick<typeof chrome.windows, "create" | "get" | "remove">;
const MIN_COMPARABLE_LISTINGS = 3;
/**
 * Retailers whose official search only renders listings in the visible tab of
 * a window. Background tabs return nothing there, so a temporary unfocused
 * popup window is used as the last attempt and closed right after reading.
 */
const VISIBLE_WINDOW_RETAILERS: ReadonlySet<TaiwanPriceSearchPlan["retailer"]> = new Set(["pchome", "shopee"]);

export async function compareTaiwanPrices(
  tabs: SearchTabs, plan: TaiwanPriceSearchPlan, signal: AbortSignal, windows?: SearchWindows,
): Promise<PriceComparisonResult | undefined> {
  const fallback = plan.fallbackKeyword === plan.searchKeyword ? undefined : plan.fallbackKeyword;
  const exact = await readSearchTab(tabs, plan, plan.searchKeyword, signal, fallback ? 6_000 : 10_000);
  if ((exact?.products.length ?? 0) >= MIN_COMPARABLE_LISTINGS) return exact ?? undefined;
  const broader = fallback ? await readSearchTab(tabs, plan, fallback, signal, 10_000) : undefined;
  const best = (broader?.products.length ?? 0) > (exact?.products.length ?? 0) ? broader : exact;
  if ((best?.products.length ?? 0) > 0 || !VISIBLE_WINDOW_RETAILERS.has(plan.retailer) || !windows) return best ?? undefined;

  // Retry once with the shorter keyword in a temporary visible window.
  const visible = await readSearchTab(tabs, plan, fallback ?? plan.searchKeyword, signal, 10_000, windows);
  return (visible?.products.length ?? 0) > 0 ? visible ?? undefined : best ?? visible ?? undefined;
}

async function readSearchTab(
  tabs: SearchTabs, plan: TaiwanPriceSearchPlan, keyword: string, signal: AbortSignal, timeoutMs: number, windows?: SearchWindows,
): Promise<PriceComparisonResult | null | undefined> {
  signal.throwIfAborted();
  const url = taiwanSearchUrl(plan.retailer, keyword);
  const searchWindow = windows ? await windows.create({ focused: false, type: "popup", url }) : undefined;
  const windowId = searchWindow?.id;
  if (windows && typeof windowId !== "number") throw new Error("無法開啟暫時搜尋視窗。");
  const tabId = windows ? searchWindow?.tabs?.[0]?.id : (await tabs.create({ active: false, url })).id;
  let closing: Promise<void> | undefined;
  const close = (): Promise<void> => closing ??= (
    windows && typeof windowId === "number" ? windows.remove(windowId)
      : typeof tabId === "number" ? tabs.remove(tabId) : Promise.resolve()
  ).catch(() => {
    // The search tab or window may already have been closed.
  });
  signal.addEventListener("abort", close, { once: true });
  let lastResult: PriceComparisonResult | null | undefined;
  let lastSignature: string | undefined;
  const deadline = Date.now() + timeoutMs;
  try {
    const id = tabId ?? (windows && typeof windowId === "number"
      ? (await windows.get(windowId, { populate: true })).tabs?.[0]?.id : undefined);
    if (typeof id !== "number") throw new Error("無法開啟背景搜尋分頁。");
    while (Date.now() < deadline) {
      signal.throwIfAborted();
      const response: unknown = await tabs.sendMessage(id, {
        type: TAIWAN_PRICE_SEARCH_READ, retailer: plan.retailer, keyword,
      }, { frameId: 0 }).catch(() => undefined);
      signal.throwIfAborted();
      if (typeof response === "object" && response !== null && "type" in response &&
        response.type === TAIWAN_PRICE_SEARCH_READ && "products" in response) {
        lastResult = summarizeTaiwanPriceSearch(plan.retailer, keyword, plan.productName, response.products, plan.productId, plan.currency) ?? null;
        const signature = JSON.stringify(lastResult?.products);
        if (lastResult && signature === lastSignature) return lastResult;
        lastSignature = signature;
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 450));
    }
    return lastResult;
  } finally {
    signal.removeEventListener("abort", close);
    await close();
  }
}
