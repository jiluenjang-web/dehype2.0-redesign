import { runNeutralizeWorkflow } from "./neutralizeWorkflow.js";
import { runNeedMatchWorkflow } from "./needMatchWorkflow.js";
import { analyzeNeedMatch, classifyPromotionWording, type ProviderFetch } from "./aiProvider.js";
import { isSupportedRetailOrigin, productPageRetailer } from "../adapters/promotionPageAdapters.js";
import { readTaiwanSearchLocation, taiwanProductIdentity, taiwanSearchRetailerForOrigin } from "../shared/taiwanPriceSearch.js";
import { isDecisionEvent, type DecisionEvent } from "../shared/decisionReplay.js";
import { TAIWAN_NEED_MATCH_AI } from "../shared/taiwanNeedMatch.js";
import { isUsRetailer, type Retailer } from "../shared/retailers.js";
import { EBAY_DESCRIPTION_FRAME, EBAY_DESCRIPTION_REQUEST, isEbayDescriptionOperation } from "../shared/ebayDescription.js";
import { loadUserNeed } from "../shared/userNeed.js";
import { getAiSettingsStatus, loadAiSettings } from "../shared/aiSettings.js";
import { AUDIT_AI_REQUEST, cleanAuditText, isAuditLines } from "../shared/promotionAudit.js";
import {
  appendDecisionEvent,
  endDecisionSession,
  finishDecisionViewsForTab,
  loadDecisionSession,
  pruneExpiredDecisionEvents,
  resetDecisionSession,
} from "./decisionReplayStorage.js";
import { analyzeDecisionReplay } from "./decisionReplayAnalysis.js";
import {
  isAnalyzeNeedMatchValuesRequest,
  isNeutralizeProductValuesRequest,
  type AnalyzeNeedMatchValuesResponse,
  type NeutralizeProductValuesResponse,
  type NeutralizeSource,
  type ProductInfoValueOnly,
} from "../shared/productInfo.js";

interface NeutralizeWorkflowDependencies {
  storage?: chrome.storage.StorageArea;
  fetchImpl?: ProviderFetch;
  createAnalysisId?: () => string;
}

let replayUpdates: Promise<unknown> = Promise.resolve();

function queueReplayUpdate<T>(update: () => Promise<T>): Promise<T> {
  const next = replayUpdates.then(update);
  replayUpdates = next.catch(() => undefined);
  return next;
}

interface NeutralizeWorkflowResult {
  productValues: ProductInfoValueOnly;
  source: NeutralizeSource;
  fallbackReason?: string;
}

if (typeof chrome !== "undefined" && chrome.sidePanel?.setPanelBehavior) {
  void chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch(() => {
      // Chrome may reject this briefly while the extension is reloading.
    });
}

if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (isRecord(message) && message.type === EBAY_DESCRIPTION_REQUEST) {
      const product = taiwanProductIdentity(sender.url ?? "");
      if (sender.frameId !== 0 || sender.tab?.id === undefined || product?.retailer !== "ebay" ||
        !isEbayDescriptionOperation(message.operation)) return false;
      void chrome.tabs.sendMessage(sender.tab.id, { type: EBAY_DESCRIPTION_FRAME, itemId: product.productId, operation: message.operation })
        .then(sendResponse, () => sendResponse({ unavailable: true }));
      return true;
    }
    if (isRecord(message) && message.type === AUDIT_AI_REQUEST && isAuditLines(message.lines)) {
      if (sender.url?.split("#")[0] !== chrome.runtime.getURL("src/sidepanel/index.html") ||
        message.consent !== true) return false;
      const lines = message.lines.map((row) => ({ ...row, text: cleanAuditText(row.text) }));
      void loadAiSettings(chrome.storage.local).then(async (settings) => {
        if (settings.state !== "remote") throw new Error("Connect an AI provider in settings.");
        return classifyPromotionWording(settings, lines, (input, init) =>
          fetch(input, { ...init, signal: AbortSignal.timeout(12_000) }));
      }).then((claims) => sendResponse({ version: 1, claims }))
        .catch(() => sendResponse(null));
      return true;
    }
    if (isRecord(message) && message.type === "getStatus") {
      void getAiSettingsStatus(chrome.storage.local).then(sendResponse);
      return true;
    }

    if (isRecord(message) && message.type === "DEHYPE_REPLAY_GET_SESSION") {
      void queueReplayUpdate(() => pruneExpiredDecisionEvents()).then((session) =>
        sendResponse({ type: "DEHYPE_REPLAY_SESSION_RESULT", session }),
      );
      return true;
    }

    if (
      isRecord(message) &&
      message.type === "DEHYPE_REPLAY_APPEND_EVENT" &&
      isDecisionEvent(message.event)
    ) {
      const url = sender.url ?? "";
      if (isSupportedRetailOrigin(url)) {
        const productRetailer = productPageRetailer(url);
        const completing = message.event.action === "PRODUCT_VIEW" && message.event.durationMs !== undefined;
        const retailer = completing ? taiwanSearchRetailerForOrigin(url) : productRetailer ?? readTaiwanSearchLocation(url)?.retailer;
        const product = message.event.product;
        const identity = typeof product?.url === "string" && taiwanProductIdentity(product.url);
        if (sender.frameId !== 0 || !retailer || !identity || identity.retailer !== retailer || product?.retailer !== retailer ||
          message.event.productId !== `${retailer}:${identity.productId}` ||
          (!completing && message.event.action !== "PRODUCT_CLICK" && !matchesReplayProductPage(sender, retailer, identity.productId))) return false;
      }
      const event =
        sender.tab?.id === undefined
          ? message.event
          : { ...message.event, tabId: sender.tab.id };
      void queueReplayUpdate(async () => {
        await finishOtherTabViews(event);
        return appendDecisionEvent(event);
      })
        .then((session) => {
          sendResponse({ type: "DEHYPE_REPLAY_SESSION_RESULT", session });
          broadcastReplaySession(session);
        });
      return true;
    }

    if (isRecord(message) && message.type === "DEHYPE_REPLAY_END_SESSION") {
      void queueReplayUpdate(() => endDecisionSession()).then((session) =>
        sendResponse({ type: "DEHYPE_REPLAY_SESSION_RESULT", session }),
      );
      return true;
    }

    if (isRecord(message) && message.type === "DEHYPE_REPLAY_RESET_SESSION") {
      void queueReplayUpdate(() => resetDecisionSession()).then((session) =>
        sendResponse({ type: "DEHYPE_REPLAY_SESSION_RESULT", session }),
      );
      return true;
    }

    if (isRecord(message) && message.type === "DEHYPE_REPLAY_ANALYZE") {
      void queueReplayUpdate(() => pruneExpiredDecisionEvents())
        .then((session) => analyzeDecisionReplay(session))
        .then((result) =>
          sendResponse({ type: "DEHYPE_REPLAY_ANALYSIS_RESULT", result }),
        )
        .catch((error: unknown) =>
          sendResponse({
            type: "DEHYPE_REPLAY_ANALYSIS_RESULT",
            result: {
              ok: false,
              message: error instanceof Error ? error.message : String(error),
            },
          }),
        );
      return true;
    }

    if (isRecord(message) && message.type === TAIWAN_NEED_MATCH_AI) {
      const retailer = productPageRetailer(sender.url ?? "");
      if (sender.frameId !== 0 || !retailer) return false;
      void analyzeTaiwanNeedMatch(retailer, message.name, message.description)
        .then(sendResponse).catch(() => sendResponse(null));
      return true;
    }

    if (isAnalyzeNeedMatchValuesRequest(message)) {
      void analyzeNeedMatchWithSavedSettings(message.productValues)
        .then((response) => sendResponse(response))
        .catch((error: unknown) =>
          sendResponse({
            type: "DEHYPE_ANALYZE_NEED_MATCH_VALUES_RESULT",
            ok: false,
            message: error instanceof Error ? error.message : String(error),
          }),
        );
      return true;
    }

    if (
      isRecord(message) &&
      message.type === "DEHYPE_GENERATE_SEARCH_KEYWORD" &&
      typeof message.productName === "string"
    ) {
      sendResponse({
        type: "DEHYPE_GENERATE_SEARCH_KEYWORD_RESULT",
        searchKeyword: localSearchKeyword(message.productName),
      });
      return false;
    }

    if (!isNeutralizeProductValuesRequest(message)) return false;

    void neutralizeWithSavedSettings(message.productValues)
      .then(({ productValues, source, fallbackReason }) => {
        const response: NeutralizeProductValuesResponse = {
          type: "DEHYPE_NEUTRALIZE_VALUES_RESULT",
          productValues,
          source,
          ...(fallbackReason ? { fallbackReason } : {}),
        };
        sendResponse(response);
      })
      .catch((error: unknown) =>
        sendResponse({
          type: "DEHYPE_NEUTRALIZE_PRODUCT_INFO_ERROR",
          message: error instanceof Error ? error.message : String(error),
        }),
      );
    return true;
  });
}

if (typeof chrome !== "undefined" && chrome.runtime?.onStartup) {
  // Apply the replay retention window even if the replay page is never opened.
  chrome.runtime.onStartup.addListener(() => {
    void queueReplayUpdate(() => pruneExpiredDecisionEvents()).catch(() => undefined);
  });
}

if (typeof chrome !== "undefined" && chrome.tabs?.onRemoved) {
  chrome.tabs.onRemoved.addListener((tabId) => {
    void queueReplayUpdate(() => finishDecisionViewsForTab(tabId)).then(broadcastReplaySession);
  });
}

export function matchesReplayProductPage(sender: chrome.runtime.MessageSender, retailer: Retailer, productId: string): boolean {
  const frame = taiwanProductIdentity(sender.url ?? "");
  if (frame?.retailer !== retailer) return false;
  if (frame.productId === productId) return true;
  // Amazon may change the ASIN in the active tab during a same-document navigation.
  const tab = retailer === "amazon" ? taiwanProductIdentity(sender.tab?.url ?? "") : undefined;
  return tab?.retailer === retailer && tab.productId === productId;
}

async function finishOtherTabViews(event: DecisionEvent): Promise<void> {
  if (event.action !== "PRODUCT_VIEW" || event.durationMs !== undefined) return;
  const session = await loadDecisionSession();
  const views = new Map<number, string>();
  let changed = false;
  const timestamp = typeof event.timestamp === "number" ? event.timestamp : Date.now();
  const events = session.events.map((candidate) => {
    if (
      candidate.action !== "PRODUCT_VIEW" ||
      candidate.durationMs !== undefined ||
      typeof candidate.tabId !== "number" ||
      candidate.tabId === event.tabId || candidate.product?.retailer !== undefined
    ) {
      return candidate;
    }
    views.set(candidate.tabId, candidate.id);
    changed = true;
    return {
      ...candidate,
      leftAt: timestamp,
      durationMs: Math.max(0, timestamp - candidate.timestamp),
    };
  });
  if (changed) {
    const next = { ...session, events };
    await chrome.storage.local.set({ decisionReplaySession: next });
  }
  void Promise.all(
    [...views].map(async ([tabId, eventId]) => {
      try {
        await chrome.tabs.sendMessage(tabId, {
          type: "DEHYPE_REPLAY_STOP_VIEW",
          eventId,
          leftAt: timestamp,
        });
      } catch {
        // The tab may have closed or no longer have a content script.
      }
    }),
  );
}

function broadcastReplaySession(session: unknown): void {
  void chrome.runtime
    .sendMessage({ type: "DEHYPE_REPLAY_SESSION_UPDATED", session })
    .catch(() => {
      // No extension page may be listening while the side panel is closed.
    });
}

function localSearchKeyword(productName: string): string {
  const keyword = productName
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .slice(0, 6)
    .join(" ");
  if (!keyword) throw new Error("Product information must include a product name.");
  return keyword;
}

export async function generateKeywordWithSavedSettings(productName: string): Promise<string> {
  return localSearchKeyword(productName);
}

export async function neutralizeWithSavedSettings(
  productValues: ProductInfoValueOnly,
  dependencies: NeutralizeWorkflowDependencies = {},
): Promise<NeutralizeWorkflowResult> {
  const storage = dependencies.storage ?? chrome.storage.local;
  try {
    const neutralizedValues = await runNeutralizeWorkflow({
      productValues,
      storage,
      ...(dependencies.fetchImpl ? { fetchImpl: dependencies.fetchImpl } : {}),
    });

    return {
      productValues: overlayModelValues(productValues, neutralizedValues),
      source: "model",
    };
  } catch (error) {
    return {
      productValues: { ...productValues },
      source: "structural",
      fallbackReason:
        error instanceof Error
          ? error.message
          : "The model response could not be used.",
    };
  }
}

async function analyzeTaiwanNeedMatch(retailer: Retailer, name: unknown, description: unknown) {
  const storage = chrome.storage.local;
  const settings = await loadAiSettings(storage);
  if (settings.state !== "remote" || !(isUsRetailer(retailer) ? settings.usNeedMatchConsent : settings.taiwanNeedMatchConsent)) return null;
  const need = await loadUserNeed(storage);
  if (!need || need.mustHave.length + need.niceToHave.length + need.exclude.length === 0) return null;
  if (typeof name !== "string" || name.length > 300 || !name.trim()) return null;
  return analyzeNeedMatch({
    settings,
    productValues: { name, ...(typeof description === "string" && { description: description.slice(0, 800) }) },
    userNeed: { ...need, minBudget: null, maxBudget: null },
    fetchImpl: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(12_000) }),
  });
}

export async function analyzeNeedMatchWithSavedSettings(
  productValues: ProductInfoValueOnly,
  dependencies: NeutralizeWorkflowDependencies = {},
): Promise<AnalyzeNeedMatchValuesResponse> {
  const storage = dependencies.storage ?? chrome.storage.local;
  const analysis = await runNeedMatchWorkflow({
    productValues,
    storage,
    ...(dependencies.fetchImpl ? { fetchImpl: dependencies.fetchImpl } : {}),
    ...(dependencies.createAnalysisId
      ? { createAnalysisId: dependencies.createAnalysisId }
      : {}),
  });

  return {
    type: "DEHYPE_ANALYZE_NEED_MATCH_VALUES_RESULT",
    ok: analysis.state === "success",
    ...(analysis.state === "error" ? { message: analysis.message } : {}),
  };
}

function overlayModelValues(
  productValues: ProductInfoValueOnly,
  modelValues: ProductInfoValueOnly,
): ProductInfoValueOnly {
  const modelOverlay: ProductInfoValueOnly = {
    ...productValues,
    ...modelValues,
  };

  for (const field of ["originalPrice", "currentPrice", "image"] as const) {
    const value = productValues[field];
    if (typeof value === "string") {
      modelOverlay[field] = value;
    } else {
      delete modelOverlay[field];
    }
  }

  return modelOverlay;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
