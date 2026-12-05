import "./sidepanel.css";
import "./decisionReplay.css";
import type { DecisionReplayAnalysisResult } from "../background/decisionReplayAnalysis.js";
import type { DecisionAction, DecisionSession, ProductReplaySnapshot } from "../shared/decisionReplay.js";
import { buildDecisionTrace, type DecisionTrace, type DecisionTraceProduct } from "../shared/decisionTrace.js";
import { isRetailer, retailers } from "../shared/retailers.js";
import { loadUserNeed, USER_NEED_STORAGE_KEY, type UserNeed } from "../shared/userNeed.js";
import { localizeDocument, t } from "./i18n.js";

function requiredElement<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Decision Replay is missing ${selector}.`);
  return element;
}

localizeDocument();

const timeline = requiredElement<HTMLOListElement>("#timeline");
const products = requiredElement<HTMLElement>("#products");
const analysis = requiredElement<HTMLElement>("#analysis");
const configureGeminiButton = requiredElement<HTMLButtonElement>("#configure-gemini");
const kpis = requiredElement<HTMLElement>("#kpis");
const attentionShare = requiredElement<HTMLElement>("#attention-share");
const journeyChart = requiredElement<HTMLElement>("#journey-chart");
const pricePath = requiredElement<HTMLElement>("#price-path");
const persuasionChart = requiredElement<HTMLElement>("#persuasion-chart");
const meta = requiredElement<HTMLElement>("#session-meta");
const intentSummary = requiredElement<HTMLElement>("#intent-summary");
let session: DecisionSession | undefined;
let savedUserNeed: UserNeed | null = null;

window.setInterval(() => {
  if (session) render();
}, 1000);

chrome.runtime.onMessage.addListener((message: unknown) => {
  if (!isRecord(message) || message.type !== "DEHYPE_REPLAY_SESSION_UPDATED" || !message.session) return;
  session = message.session as DecisionSession;
  render();
});

requiredElement<HTMLButtonElement>("#analyze").addEventListener("click", async () => {
  setAnalysisMessage(t("replayAnalyzing", "Analyzing the local replay..."));
  configureGeminiButton.hidden = true;
  try {
    const response: unknown = await chrome.runtime.sendMessage({ type: "DEHYPE_REPLAY_ANALYZE" });
    renderAnalysis(isRecord(response) ? response.result as DecisionReplayAnalysisResult | undefined : undefined);
  } catch (error) {
    setAnalysisMessage(error instanceof Error ? error.message : t("replayAnalysisNotStarted", "Replay analysis could not be started."));
  }
});

configureGeminiButton.addEventListener("click", () => {
  window.location.href = "./index.html#settings";
});

requiredElement<HTMLButtonElement>("#reset").addEventListener("click", async () => {
  const response: unknown = await chrome.runtime.sendMessage({ type: "DEHYPE_REPLAY_RESET_SESSION" });
  session = isRecord(response) ? response.session as DecisionSession | undefined : undefined;
  render();
});

void load();

chrome.storage.onChanged.addListener((changes: Record<string, { newValue?: unknown }>, areaName: string) => {
  if (areaName !== "local") return;
  const replay = changes.decisionReplaySession?.newValue;
  if (replay) {
    session = replay as DecisionSession;
    render();
  }
  if (USER_NEED_STORAGE_KEY in changes) {
    void loadUserNeed(chrome.storage.local)
      .catch(() => null)
      .then((value) => {
        savedUserNeed = value;
        render();
      });
  }
});

async function load(): Promise<void> {
  const [response, userNeed] = await Promise.all([
    chrome.runtime.sendMessage({ type: "DEHYPE_REPLAY_GET_SESSION" }) as Promise<unknown>,
    loadUserNeed(chrome.storage.local).catch(() => null),
  ]);
  session = isRecord(response) ? response.session as DecisionSession | undefined : undefined;
  savedUserNeed = userNeed;
  render();
}

function render(): void {
  if (!session) return;
  meta.textContent = t("replayMeta", "{0} events · started {1}", session.events.length, formatTime(session.startedAt));
  renderIntentSummary();
  renderDashboard(buildDecisionTrace(sessionWithSavedBudget(session)));
  renderTimeline(session);
  renderProducts(session);
}

function renderTimeline(current: DecisionSession): void {
  const events = current.events.filter((event) => event.action !== "PRODUCT_CLICK" || event.durationMs === undefined)
    .sort((a, b) => a.timestamp - b.timestamp);
  const viewed = new Set<string>();
  timeline.replaceChildren();
  if (!events.length) {
    timeline.innerHTML = `<li class="empty">${escapeHtml(t("replayNoActivity", "No product activity yet."))}</li>`;
    return;
  }
  for (const event of events) {
    const item = document.createElement("li");
    item.className = "timeline-item";
    const product = event.product;
    const isRevisit = event.action === "PRODUCT_VIEW" && event.productId !== undefined && viewed.has(event.productId);
    const label = event.action === "PRODUCT_VIEW"
      ? (isRevisit ? t("replayRevisited", "Revisited") : event.durationMs === undefined ? t("replayViewing", "Viewing") : t("replayViewed", "Viewed"))
      : actionLabel(event.action, Boolean(event.product));
    if (event.action === "PRODUCT_VIEW" && event.productId) viewed.add(event.productId);
    const duration = event.action === "PRODUCT_VIEW"
      ? `<span class="duration">${formatDuration(event.durationMs ?? Date.now() - event.timestamp)}</span>`
      : "";
    const facts = productContext(product);
    item.innerHTML = `<span class="time">${formatTime(event.timestamp)}</span><span><span class="event-action">${escapeHtml(label)}</span> <span class="event-name">${escapeHtml(product?.name ?? event.productId ?? t("replaySession", "Session"))}</span>${facts ? `<small class="event-context">${escapeHtml(facts)}</small>` : ""}</span><span class="price">${escapeHtml(product?.currentPrice ?? "")}</span>${duration}`;
    timeline.append(item);
  }
}

function renderDashboard(trace: DecisionTrace): void {
  const alignment = trace.budgetAlignment;
  const budgetText = alignment
    ? alignment.status === "within-budget"
      ? t("replayUnderBudget", "{0} under budget", formatMoney(alignment.difference ?? 0, alignment.currency))
      : alignment.status === "over-budget"
        ? t("replayOverBudget", "{0} over budget", formatMoney(Math.abs(alignment.difference ?? 0), alignment.currency))
        : t("replayBudgetUnavailable", "Budget alignment unavailable")
    : t("replayNoBudget", "No budget recorded");
  kpis.innerHTML = [
    kpiValue(String(trace.products.length), t("kpiProducts", "Products explored")),
    kpiValue(formatDuration(trace.totalDecisionTimeMs), t("kpiDecisionTime", "Decision time")),
    kpiValue(String(trace.comparisonCount), t("kpiComparisons", "Comparisons")),
    kpiValue(String(trace.revisitCount), t("kpiRevisits", "Revisits")),
    kpiValue(trace.finalPriceLabel ?? "—", t("kpiLastClick", "Last cart or buy click")),
    kpiValue(budgetText, t("kpiBudget", "Budget alignment")),
  ].join("");

  attentionShare.innerHTML = trace.products.length
    ? trace.products.map((product, index) => attentionTile(product, index)).join("")
    : emptyChart(t("replayNoViews", "No completed product views yet."));

  const productById = new Map(trace.products.map((product) => [product.productId, product]));
  journeyChart.innerHTML = trace.sequence.length
    ? trace.sequence.map((productId, index) => {
      const product = productById.get(productId);
      const revisit = trace.sequence.slice(0, index).includes(productId);
      return `<span class="journey-node"><strong>${revisit ? "↻" : "👀"}</strong><span>${escapeHtml(product?.name ?? productId)}</span></span>${index < trace.sequence.length - 1 ? '<span class="journey-arrow">→</span>' : ""}`;
    }).join("")
    : emptyChart(t("replayNoJourney", "No product journey yet."));

  pricePath.innerHTML = trace.sequence.length
    ? trace.sequence.map((productId) => {
      const product = productById.get(productId);
      return `<span class="price-node">${escapeHtml(product?.currentPrice ?? t("unknown", "Unknown"))}</span>`;
    }).join('<span class="journey-arrow">→</span>')
    : emptyChart(t("replayNoPricePath", "Price path unavailable."));

  const maxSignals = Math.max(...trace.persuasionSignals.map((signal) => signal.count), 0);
  persuasionChart.innerHTML = trace.persuasionSignals.length
    ? trace.persuasionSignals.map((signal) => barRow(signal.persuasionType, maxSignals ? signal.count / maxSignals : 0, String(signal.count))).join("")
    : emptyChart(t("replayNoSignals", "No persuasion signals recorded."));
}

function kpiValue(value: string, label: string): string {
  return `<div class="kpi"><strong>${escapeHtml(value)}</strong><span>${escapeHtml(label)}</span></div>`;
}

function barRow(label: string, ratio: number, value: string): string {
  return `<div class="bar-row"><div class="bar-label"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div><div class="bar-track"><span style="width:${Math.max(0, Math.min(100, ratio * 100))}%"></span></div></div>`;
}

function renderIntentSummary(): void {
  if (!savedUserNeed) {
    intentSummary.textContent = t("replayNoIntent", "No saved purchase intent yet.");
    return;
  }
  const budgetRange = formatBudgetRange(savedUserNeed.minBudget, savedUserNeed.maxBudget, savedUserNeed.budgetCurrency);
  const criteriaCount = savedUserNeed.mustHave.length + savedUserNeed.niceToHave.length + savedUserNeed.exclude.length;
  intentSummary.textContent = criteriaCount === 1
    ? t("replayIntentOne", "{0} · 1 saved criterion", budgetRange)
    : t("replayIntentMany", "{0} · {1} saved criteria", budgetRange, criteriaCount);
}

function sessionWithSavedBudget(current: DecisionSession): DecisionSession {
  const withoutIntent: DecisionSession = { ...current };
  delete withoutIntent.intent;
  return savedUserNeed?.maxBudget == null || !savedUserNeed.budgetCurrency
    ? withoutIntent
    : { ...withoutIntent, intent: { budget: String(savedUserNeed.maxBudget), budgetCurrency: savedUserNeed.budgetCurrency } };
}

function formatBudgetRange(minimum: number | null, maximum: number | null, currency: string | undefined): string {
  if (minimum === null && maximum === null) return t("budgetNotSet", "Budget not set");
  if (!currency) return t("budgetChooseCurrency", "Choose your saved budget currency in User Need");
  if (minimum === null) return t("budgetUpTo", "Budget up to {0}", formatMoney(maximum ?? 0, currency));
  if (maximum === null) return t("budgetFrom", "Budget from {0}", formatMoney(minimum, currency));
  return t("budgetRange", "Budget {0}–{1}", formatMoney(minimum, currency), formatMoney(maximum, currency));
}

function attentionTile(product: DecisionTraceProduct, index: number): string {
  const ratio = Math.max(0, Math.min(1, product.attentionShare));
  const label = product.name ?? product.productId;
  const percent = `${Math.round(ratio * 100)}%`;
  return `<div class="attention-tile attention-tile-${index % 4}" style="flex-grow:${Math.max(ratio, 0.02)}" title="${escapeHtml(label)} — ${percent}"><strong>${percent}</strong><span>${escapeHtml(label)}</span></div>`;
}

function emptyChart(message: string): string {
  return `<p class="empty">${escapeHtml(message)}</p>`;
}

type ProductTotals = ProductReplaySnapshot & { durationMs: number };

function renderProducts(current: DecisionSession): void {
  const byProduct = new Map<string, ProductTotals>();
  for (const event of current.events) {
    if (!event.product) continue;
    const previous = byProduct.get(event.product.productId);
    const totals: ProductTotals = { ...previous, ...event.product, durationMs: previous?.durationMs ?? 0 };
    totals.durationMs += event.durationMs ?? (event.action === "PRODUCT_VIEW" ? Date.now() - event.timestamp : 0);
    byProduct.set(event.product.productId, totals);
  }
  products.replaceChildren();
  if (!byProduct.size) {
    products.innerHTML = `<p class="empty">${escapeHtml(t("replayNoProducts", "No products viewed yet."))}</p>`;
    return;
  }
  for (const product of byProduct.values()) {
    const row = document.createElement("div");
    row.className = "product-row";
    const facts = [productContext(product), product.discount, product.stockAmount]
      .filter((value): value is string => Boolean(value))
      .map((value) => escapeHtml(value))
      .join(" · ");
    row.innerHTML = `<span class="product-name">${escapeHtml(product.name)}${facts ? `<small>${facts}</small>` : ""}</span><span class="product-price">${escapeHtml(product.currentPrice ?? "")}</span><span class="duration">${formatDuration(product.durationMs)}</span>`;
    products.append(row);
  }
}

function renderAnalysis(result: DecisionReplayAnalysisResult | undefined): void {
  if (!result?.ok) {
    setAnalysisMessage(result?.message ?? t("replayAnalysisUnavailable", "Analysis unavailable. Replay collection continues."));
    configureGeminiButton.hidden = false;
    return;
  }
  configureGeminiButton.hidden = true;
  analysis.replaceChildren();
  const structured = result.analysis;
  const groups: Array<[string, string[]]> = [
    [t("analysisWhatHappened", "What happened"), structured.summary ? [structured.summary] : []],
    [t("analysisJourney", "Journey insights"), structured.journeyInsights.map((item) => `${item.title ?? ""}: ${item.observation}`)],
    [t("analysisAttention", "Attention insights"), structured.attentionInsights.map((item) => item.observation)],
    [t("analysisInfluence", "Potential influence"), structured.potentialInfluences.map((item) => `${item.persuasionType ?? ""}: ${item.observation}`)],
    [t("analysisReflection", "Reflection"), structured.reflection],
    [t("analysisUncertainty", "Uncertainty"), structured.uncertainty],
  ];
  for (const [title, values] of groups) {
    const group = document.createElement("div");
    group.className = "analysis-group";
    group.innerHTML = `<h3>${escapeHtml(title)}</h3><ul>${values.map((value) => `<li>${escapeHtml(value)}</li>`).join("") || `<li>${escapeHtml(t("analysisNoSignal", "No signal recorded."))}</li>`}</ul>`;
    analysis.append(group);
  }
}

function setAnalysisMessage(message: string): void {
  analysis.innerHTML = `<p class="empty">${escapeHtml(message)}</p>`;
}

function actionLabel(action: DecisionAction, hasProduct: boolean): string {
  if (action === "PRODUCT_CLICK" && hasProduct) return t("actionProductLink", "Product link clicked");
  switch (action) {
    case "ADD_TO_CART": return t("actionAddToCart", "Add to cart clicked");
    case "REMOVE_FROM_CART": return t("actionRemove", "Remove clicked");
    case "CHECKOUT": return t("actionCheckout", "Buy or checkout clicked");
    case "VARIANT_CHANGE": return t("actionVariant", "Variant changed");
    case "PRODUCT_CLICK": return t("actionClicked", "Clicked");
    case "PRODUCT_VIEW": return t("replayViewed", "Viewed");
    default: return assertNever(action);
  }
}

function assertNever(value: never): never {
  throw new Error(`Unexpected replay action: ${String(value)}`);
}

function productContext(product: Pick<ProductReplaySnapshot, "retailer" | "selectedVariant"> | undefined): string {
  return [isRetailer(product?.retailer) ? retailers[product.retailer] : undefined, product?.selectedVariant]
    .filter(Boolean).join(" · ");
}

function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDuration(durationMs: number): string {
  return `${Math.round(durationMs / 1000)}s`;
}

function formatMoney(value: number, currency: string | undefined): string {
  return `${currency === "TWD" ? "NT$" : currency ? `${currency} ` : "$"}${Math.abs(value).toFixed(2)}`;
}

const HTML_ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" };

function escapeHtml(value: unknown): string {
  return String(value).replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
