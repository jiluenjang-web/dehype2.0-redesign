import { temuProductAdapter as productAdapter } from "../adapters/promotionPageAdapters";
import type { ProductInfo } from "../shared/productInfo";

const EXTRACTION_TIMEOUT_MS = 1_500;
const EXTRACTION_DEBOUNCE_MS = 75;

export interface WaitOptions {
  timeoutMs?: number;
  debounceMs?: number;
  getPageUrl?: () => string;
  observerFactory?: (
    callback: MutationCallback,
  ) => Pick<MutationObserver, "observe" | "disconnect">;
}

export function extractCurrentProduct(
  sourceDocument: Document,
  pageUrl: string = window.location.href,
): ProductInfo | undefined {
  if (!productAdapter.isSupportedPage(pageUrl)) return undefined;
  return productAdapter.extractProductInfo(sourceDocument, pageUrl);
}

export async function waitForCurrentProduct(
  sourceDocument: Document,
  options: WaitOptions = {},
): Promise<ProductInfo | undefined> {
  const getPageUrl = options.getPageUrl ?? (() => window.location.href);
  const timeoutMs = options.timeoutMs ?? EXTRACTION_TIMEOUT_MS;
  const debounceMs = options.debounceMs ?? EXTRACTION_DEBOUNCE_MS;
  const observerFactory =
    options.observerFactory ??
    ((callback: MutationCallback) => new MutationObserver(callback));
  const firstUrl = getPageUrl();
  if (!productAdapter.isSupportedPage(firstUrl)) return undefined;

  let latest = tryExtract(sourceDocument, firstUrl);
  if (latest?.currentPrice) return latest;

  return new Promise((resolve) => {
    let debounceTimer: number | undefined;
    let settled = false;
    const finish = (product: ProductInfo | undefined): void => {
      if (settled) return;
      settled = true;
      observer.disconnect();
      window.clearTimeout(timeoutTimer);
      if (debounceTimer !== undefined) window.clearTimeout(debounceTimer);
      resolve(product);
    };
    const check = (): void => {
      const url = getPageUrl();
      if (!productAdapter.isSupportedPage(url)) {
        finish(undefined);
        return;
      }
      latest = tryExtract(sourceDocument, url) ?? latest;
      if (latest?.currentPrice) finish(latest);
    };
    const observer = observerFactory(() => {
      if (debounceTimer !== undefined) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(check, debounceMs);
    });
    const timeoutTimer = window.setTimeout(() => finish(latest), timeoutMs);

    observer.observe(sourceDocument.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
}

function tryExtract(sourceDocument: Document, pageUrl: string): ProductInfo | undefined {
  try {
    return extractCurrentProduct(sourceDocument, pageUrl);
  } catch {
    return undefined;
  }
}
