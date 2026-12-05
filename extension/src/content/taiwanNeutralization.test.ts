import { describe, expect, it } from "vitest";
import { findTaiwanNeutralRoot, findTaiwanNeutralizationTargets, readTaiwanProductCopy, usableTaiwanRewrite } from "../adapters/taiwanNeutralization";
import type { TaiwanRetailer } from "../shared/structuredOffers";
import { applyInlineRebuild } from "./inlineRebuilder";

const retailPages: [TaiwanRetailer, string][] = [
  ["shopee", `<section class="card">
    <h1 class="auau1S">手機殼</h1><div class="pyzxvq">$239</div>
    <button class="selection-box-selected">15 Pro</button>
    <div class="mini-vouchers" id="offer"><h2>賣場優惠券</h2><button>領取</button></div>
    <section id="more"><h2>促銷組合</h2><p>2 件折 $15</p></section>
    <section id="shipping"><h2>運送</h2><p>運費 $0 起</p></section>
    <button id="purchase">直接購買</button></section>`],
  ["momo", `<main><div><div data-testid="goods-info"><div data-testid="goods-name-content">寵物餐盒</div></div>
    <div data-testid="price-primary-row"><span class="font-price">759</span></div>
    <div class="py-5"><div id="offer">折價券：滿額折 $50</div>
      <a id="more" href="/edm/card.jsp">刷mo卡享3%，回饋上限翻倍</a>
      <div id="exclusion">折價券：特惠商品，不適用折價券</div></div>
    <select id="variant"><option selected>雞肉口味</option></select>
    <div id="shipping">快速到貨</div><button id="purchase">加入購物車</button></div></main>`],
  ["pchome", `<main><section data-regression="prod_info"><h1>電動工具</h1>
    <div data-regression="prod_price"><span data-regression="prod_redPrice">$188</span></div>
    <div id="offer" data-regression="prod_discount"><p data-regression="prod_discount_title">滿額享 88 折</p></div>
    <div id="more" data-regression="prod_promotions"><p data-regression="prod_promoItem">登錄送 P 幣</p></div>
    <div id="shipping">24h 到貨</div><button id="purchase" data-regression="product_button_buyNow">立即購買</button>
    </section></main>`],
];

describe("Taiwan retailer local neutralization", () => {
  it.each(retailPages)("hides and restores %s promotional surfaces without mutating product controls", (retailer, html) => {
    document.body.innerHTML = html;
    const root = findTaiwanNeutralRoot(document, retailer)!;
    const before = root.outerHTML;
    const purchase = root.querySelector("#purchase");
    const restore = applyInlineRebuild(document, undefined, {
      source: "structural",
      preservedProductSurface: root,
      findNeutralizationTargets: () => findTaiwanNeutralizationTargets(root, retailer),
      onRestore: () => {},
    });
    expect(restore.suppressedElementCount).toBe(2);
    for (const selector of ["#offer", "#more"]) expect(getComputedStyle(root.querySelector(selector)!).display).toBe("none");
    expect(root.querySelector("#purchase")).toBe(purchase);
    for (const selector of ["#shipping", "#purchase", "#exclusion", "#variant"]) {
      const element = root.querySelector(selector);
      if (element) expect(getComputedStyle(element).display).not.toBe("none");
    }
    expect(restore.appliedFields).toEqual([]);
    restore.restore();
    expect(root.outerHTML).toBe(before);
  });

  it("hides Shopee add-on deals and flash-sale countdowns but keeps price and variants", () => {
    document.body.innerHTML = `<section class="card"><h1 class="auau1S">保溫杯</h1>
      <div id="flash"><span>限時特賣</span><span>結束於</span><span>01</span>:<span>59</span>:<span>08</span></div>
      <div class="pyzxvq" id="price">$290</div>
      <button class="selection-box-selected" id="variant">深藍</button>
      <section id="addon"><h2>加購優惠</h2><p>加 $49 換購杯刷</p></section>
      <section id="shipping"><h2>運送</h2><p>運費 $0 起</p></section>
      <button id="purchase">直接購買</button></section>`;
    const root = findTaiwanNeutralRoot(document, "shopee")!;
    const targets = findTaiwanNeutralizationTargets(root, "shopee");
    expect(targets.map(({ element }) => element.id).sort()).toEqual(["addon", "flash"]);
    expect(targets.find(({ element }) => element.id === "flash")?.reason).toBe("countdown");
  });

  it("leaves purchase controls visible even when a promotional selector matches their container", () => {
    document.body.innerHTML = `<section class="card"><h1 class="auau1S">手機殼</h1>
      <section class="mini-vouchers"><button aria-label="立即購買"><svg></svg></button></section>
      <div data-testid="promotion-countdown">倒數 10 秒</div>
    </section>`;
    const root = findTaiwanNeutralRoot(document, "shopee")!;
    const targets = findTaiwanNeutralizationTargets(root, "shopee");
    expect(targets.map(({ reason }) => reason)).toEqual(["countdown"]);
  });

  it.each(retailPages)("rewrites and restores %s product copy without altering links or controls", (retailer, html) => {
    document.body.innerHTML = html;
    const root = findTaiwanNeutralRoot(document, retailer)!;
    const title = root.querySelector('h1, [data-testid="goods-name-content"]')!;
    title.innerHTML = '<a href="/brand">品牌</a> 熱銷首選｜保溫杯 500mL';
    title.insertAdjacentHTML("afterend", '<p itemprop="description">限時推薦｜不鏽鋼杯身</p>');
    const original = root.outerHTML;
    const brand = title.querySelector("a");
    const copy = readTaiwanProductCopy(root, retailer);
    expect(copy.map(({ field, value }) => [field, value])).toEqual([
      ["name", "熱銷首選｜保溫杯 500mL"], ["description", "限時推薦｜不鏽鋼杯身"],
    ]);
    const handle = applyInlineRebuild(document, undefined, {
      source: "model",
      copyRewrites: copy.flatMap(({ field, parts }) => parts.map((part) => ({
        ...part, field, value: field === "name" ? "保溫杯 500mL" : "不鏽鋼杯身",
      }))),
      preservedProductSurface: root,
      findNeutralizationTargets: () => findTaiwanNeutralizationTargets(root, retailer),
      onRestore: () => {},
    });
    expect(handle.appliedFields).toEqual(["name", "description"]);
    expect(title.textContent).toBe("品牌 保溫杯 500mL");
    expect(title.querySelector("a")).toBe(brand);
    expect(root.querySelector('[itemprop="description"]')?.textContent).toBe("不鏽鋼杯身");
    expect(handle.suppressedElementCount).toBe(2);
    handle.restore();
    expect(root.outerHTML).toBe(original);
  });

  it("rejects model changes to numeric facts and leaves subsequent site edits in place", () => {
    expect(usableTaiwanRewrite("熱銷首選｜保溫杯 500mL", "保溫杯 750mL")).toBeUndefined();
    expect(usableTaiwanRewrite("熱銷首選｜保溫杯 500mL", "保溫杯 500mL")).toBe("保溫杯 500mL");
    document.body.innerHTML = retailPages[0]![1];
    const root = findTaiwanNeutralRoot(document, "shopee")!;
    const [copy] = readTaiwanProductCopy(root, "shopee");
    const part = copy!.parts[0]!;
    const handle = applyInlineRebuild(document, undefined, {
      source: "model",
      copyRewrites: [{ ...part, field: "name", value: "透明手機殼" }],
      preservedProductSurface: root,
      findNeutralizationTargets: () => [],
      onRestore: () => {},
    });
    part.node.data = "網站更新的商品名稱";
    handle.restore();
    expect(part.node.data).toBe("網站更新的商品名稱");
  });

  it.each([
    ["momo", '<ul data-testid="goods-description"><li>可拆式中栓</li><li>寬口設計</li></ul>'],
    ["pchome", '<div class="c-boxGrid__item--prodBriefingArea" role="button" tabindex="0"><ul class="c-blockCombine__list--prodSlogan"><li>可拆式中栓</li><li>寬口設計</li><li><button>閱讀更多</button></li></ul></div>'],
  ] as const)("captures both public %s description bullets as distinct text nodes", (retailer, html) => {
    document.body.innerHTML = `<main>${html}</main>`;
    const [description] = readTaiwanProductCopy(document.querySelector("main")!, retailer);
    expect(description?.value).toBe("可拆式中栓\n寬口設計");
    expect(description?.parts.map(({ node }) => node.parentElement?.tagName)).toEqual(["LI", "LI"]);
  });
});
