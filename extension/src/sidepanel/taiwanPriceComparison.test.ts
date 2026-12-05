import { expect, it, vi } from "vitest";
import { compareTaiwanPrices } from "./taiwanPriceComparison";
import { TAIWAN_PRICE_SEARCH_PLAN, TAIWAN_PRICE_SEARCH_READ } from "../shared/taiwanPriceSearch";

it("uses a temporary PChome window when background tabs return no usable listings", async () => {
  vi.useFakeTimers();
  try {
    const tabs = {
      create: vi.fn().mockResolvedValueOnce({ id: 11 }).mockResolvedValueOnce({ id: 12 }),
      sendMessage: vi.fn(async (tabId: number) => tabId === 13 ? {
        type: TAIWAN_PRICE_SEARCH_READ,
        products: [
          { name: "原商品", priceStr: "$1935", productUrl: "https://24h.pchome.com.tw/prod/DEBWN3-A900JXKJ3" },
          { name: "另一個保溫瓶", priceStr: "$399", productUrl: "https://24h.pchome.com.tw/prod/DEBWN3-A900JXKJ4" },
        ],
      } : undefined),
      remove: vi.fn().mockResolvedValue(undefined),
    };
    const windows = {
      create: vi.fn().mockResolvedValue({ id: 2 }),
      get: vi.fn().mockResolvedValue({ id: 2, tabs: [{ id: 13 }] }),
      remove: vi.fn().mockResolvedValue(undefined),
    };
    const result = compareTaiwanPrices(tabs, {
      type: TAIWAN_PRICE_SEARCH_PLAN, retailer: "pchome", productId: "DEBWN3-A900JXKJ3",
      productName: "原商品", searchKeyword: "真空保溫瓶500ml", fallbackKeyword: "保溫瓶",
    }, new AbortController().signal, windows);
    await vi.runAllTimersAsync();
    expect((await result)?.products.map(({ name }) => name)).toEqual(["另一個保溫瓶"]);
    expect(windows.create).toHaveBeenCalledWith({ focused: false, type: "popup",
      url: "https://24h.pchome.com.tw/search/%E4%BF%9D%E6%BA%AB%E7%93%B6" });
    expect(windows.remove).toHaveBeenCalledExactlyOnceWith(2);
    expect(tabs.remove.mock.calls).toEqual([[11], [12]]);
  } finally {
    vi.useRealTimers();
  }
});

it("uses a temporary Shopee window with the short keyword when background tabs return no listings", async () => {
  vi.useFakeTimers();
  try {
    const tabs = {
      create: vi.fn().mockResolvedValueOnce({ id: 21 }).mockResolvedValueOnce({ id: 22 }),
      sendMessage: vi.fn(async (tabId: number) => tabId === 23 ? {
        type: TAIWAN_PRICE_SEARCH_READ,
        products: [
          { name: "K2 替換吸嘴", priceStr: "$40", productUrl: "https://shopee.tw/product/2553678/25253151749" },
          { name: "矽膠吸管 4 入", priceStr: "$73", productUrl: "https://shopee.tw/product/1/2" },
          { name: "不鏽鋼吸管組", priceStr: "$120", productUrl: "https://shopee.tw/product/3/4" },
        ],
      } : { type: TAIWAN_PRICE_SEARCH_READ, products: [] }),
      remove: vi.fn().mockResolvedValue(undefined),
    };
    const windows = {
      create: vi.fn().mockResolvedValue({ id: 3 }),
      get: vi.fn().mockResolvedValue({ id: 3, tabs: [{ id: 23 }] }),
      remove: vi.fn().mockResolvedValue(undefined),
    };
    const result = compareTaiwanPrices(tabs, {
      type: TAIWAN_PRICE_SEARCH_PLAN, retailer: "shopee", productId: "2553678.25253151749",
      productName: "K2 替換吸嘴", searchKeyword: "K2 替換吸嘴 吸管", fallbackKeyword: "吸管",
    }, new AbortController().signal, windows);
    await vi.runAllTimersAsync();
    expect((await result)?.products.map(({ name }) => name)).toEqual(["矽膠吸管 4 入", "不鏽鋼吸管組"]);
    expect(windows.create).toHaveBeenCalledWith({ focused: false, type: "popup",
      url: "https://shopee.tw/search?keyword=%E5%90%B8%E7%AE%A1" });
    expect(windows.remove).toHaveBeenCalledExactlyOnceWith(3);
    expect(tabs.remove.mock.calls).toEqual([[21], [22]]);
  } finally {
    vi.useRealTimers();
  }
});

it("does not open a window for retailers whose background search works", async () => {
  const tabs = {
    create: vi.fn().mockResolvedValue({ id: 31 }),
    sendMessage: vi.fn(async () => undefined),
    remove: vi.fn().mockResolvedValue(undefined),
  };
  const windows = { create: vi.fn(), get: vi.fn(), remove: vi.fn() };
  vi.useFakeTimers();
  try {
    const result = compareTaiwanPrices(tabs, {
      type: TAIWAN_PRICE_SEARCH_PLAN, retailer: "momo", productId: "8881689",
      productName: "保溫瓶", searchKeyword: "保溫瓶",
    }, new AbortController().signal, windows);
    await vi.runAllTimersAsync();
    expect(await result).toBeUndefined();
    expect(windows.create).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});
