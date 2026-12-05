import type { GetPageStateResponse } from "../shared/productInfo.js";
import { isRetailer } from "../shared/retailers.js";

/** Small DOM and message guards shared by the side panel modules. */

export function isPageStateResponse(value: unknown): value is GetPageStateResponse {
  return isRecord(value) &&
    value.type === "DEHYPE_PAGE_STATE_RESULT" &&
    typeof value.neutralized === "boolean" &&
    typeof value.priceComparisonActive === "boolean" &&
    (value.priceComparisonSupported === undefined || typeof value.priceComparisonSupported === "boolean") &&
    typeof value.supportedProduct === "boolean" &&
    (value.localNeutralization === undefined || typeof value.localNeutralization === "boolean") &&
    (value.retailer === undefined || isRetailer(value.retailer));
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function errorMessage(error: unknown): string { return error instanceof Error ? error.message : String(error); }

export function requiredElement<ElementType extends Element>(selector: string): ElementType {
  const element = document.querySelector<ElementType>(selector);
  if (!element) throw new Error(`Side Panel element not found: ${selector}`);
  return element;
}
