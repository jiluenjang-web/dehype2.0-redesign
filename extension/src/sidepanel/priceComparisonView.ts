import { isBinInBudget, type PriceBin } from "../shared/priceComparison.js";
import type { PriceComparisonResult } from "../shared/productInfo.js";
import { isRetailer } from "../shared/retailers.js";
import type { UserNeed } from "../shared/userNeed.js";
import { isRecord } from "./dom.js";

/** Pure rendering helpers for the Price Comparing view. */

export function createPriceBars(bins: PriceBin[], currency: string, userNeed?: Pick<UserNeed, "minBudget" | "maxBudget" | "budgetCurrency">): HTMLElement[] {
  const maximumCount = Math.max(...bins.map(({ count }) => count), 1);
  return bins.map((bin) => {
    const inBudget = userNeed?.budgetCurrency === currency &&
      isBinInBudget(bin, userNeed.minBudget, userNeed.maxBudget);
    const group = document.createElement("div");
    group.className = `price-bar-group${inBudget ? " in-budget" : ""}`;
    const column = document.createElement("div");
    column.className = `price-bar-column${inBudget ? " in-budget" : ""}`;
    if (inBudget) {
      column.title = "Within your budget range";
      column.setAttribute("aria-label", "Within budget range");
    }
    const count = document.createElement("span");
    count.className = "price-bar-count";
    count.textContent = String(bin.count);
    const bar = document.createElement("span");
    bar.className = "price-bar";
    bar.style.height = `${(bin.count / maximumCount) * 100}%`;
    column.append(count, bar);
    const label = document.createElement("span");
    label.className = "price-bar-label";
    label.textContent = `${formatPrice(bin.lower, currency)}-${formatPrice(bin.upper, currency)}`;
    group.append(column, label);
    return group;
  });
}

export function budgetLabel(userNeed: UserNeed, currency: string): string {
  if (userNeed.minBudget === null && userNeed.maxBudget === null) return "";
  if (!userNeed.budgetCurrency) return "Choose your saved budget currency to compare prices.";
  if (userNeed.budgetCurrency !== currency) return `Budget in ${userNeed.budgetCurrency} · listings in ${currency}`;
  const minimum = userNeed.minBudget === null ? "no min" : formatPrice(userNeed.minBudget, currency);
  const maximum = userNeed.maxBudget === null ? "no max" : formatPrice(userNeed.maxBudget, currency);
  return `Budget: ${minimum} - ${maximum}`;
}

export function formatPrice(value: number, currency = ""): string {
  if (currency === "TWD") return `NT$${value.toLocaleString("zh-TW", { maximumFractionDigits: 2 })}`;
  return `${value.toFixed(2)} ${currency}`.trim();
}

export function isPriceComparisonResult(value: unknown): value is PriceComparisonResult {
  return isRecord(value) && value.type === "DEHYPE_PRICE_COMPARISON_RESULT" && (value.source === "api" || value.source === "dom") &&
    (value.retailer === undefined || isRetailer(value.retailer)) && Array.isArray(value.products) && typeof value.productName === "string" &&
    typeof value.searchKeyword === "string" && typeof value.min === "number" && typeof value.max === "number" && typeof value.median === "number";
}

export function isPriceComparisonError(value: unknown): value is { type: string; message: string } {
  return isRecord(value) && value.type === "DEHYPE_PRICE_COMPARISON_ERROR" && typeof value.message === "string";
}
