import { loadAiSettings, type StorageAreaLike } from "../shared/aiSettings.js";
import {
  buildReplayAnalysisPayload,
  type DecisionSession,
  type ReplayAnalysisPayload,
} from "../shared/decisionReplay.js";

const ANALYSIS_SYSTEM_PROMPT = [
  "You are analyzing a user's shopping decision replay.",
  "Help the user understand how the decision unfolded. Do not judge the decision or recommend what to buy.",
  "Use only the provided deterministic trace and do not recalculate basic metrics.",
  "Do not invent missing information or infer causality from temporal sequence.",
  "Persuasion records are page environment signals, not proof of exposure or influence.",
  "Cart and checkout actions are button interactions. Never infer a cart update, order, payment, or purchase from them. Keep retailer currencies distinct.",
  "Use cautious language such as may have, potentially, coincided with, occurred during, temporal association, and possible influence.",
  "Never say caused, definitely influenced, manipulated you, or because of X.",
  "Return only JSON with: summary (string), journeyInsights (array of {productId?: string, title: string, observation: string}), attentionInsights (array of {productId: string, observation: string}), potentialInfluences (array of {productId?: string, persuasionType: string, observation: string}), reflection (array of strings), uncertainty (array of strings).",
].join(" ");

export interface DecisionInsight {
  productId?: string;
  persuasionType?: string;
  title?: string;
  observation: string;
}

export interface DecisionAnalysis {
  summary: string;
  journeyInsights: DecisionInsight[];
  attentionInsights: DecisionInsight[];
  potentialInfluences: DecisionInsight[];
  reflection: string[];
  uncertainty: string[];
}

export type DecisionReplayAnalysisResult =
  | { ok: true; payload: ReplayAnalysisPayload; analysis: DecisionAnalysis }
  | { ok: false; payload: ReplayAnalysisPayload; message: string };

type AnalysisFetch = (input: string, init: RequestInit) => Promise<Pick<Response, "ok" | "statusText" | "json">>;

export interface DecisionReplayAnalysisDependencies {
  storage?: StorageAreaLike;
  fetchImpl?: AnalysisFetch;
}

export async function analyzeDecisionReplay(
  session: DecisionSession,
  dependencies: DecisionReplayAnalysisDependencies = {},
): Promise<DecisionReplayAnalysisResult> {
  const payload = buildReplayAnalysisPayload(session);
  const settings = await loadAiSettings(dependencies.storage ?? chrome.storage.local);
  if (settings.state !== "remote" || settings.provider !== "gemini") {
    const hasGeminiCredentials = settings.provider === "gemini" && Boolean(settings.model && settings.apiKey);
    return {
      ok: false,
      payload,
      message: hasGeminiCredentials
        ? "Gemini is configured, but remote consent is not enabled. Open Dehype settings, enable consent, and save settings."
        : "Configure Gemini, enter a model and API key, enable remote consent, and save settings.",
    };
  }

  try {
    const modelPath = settings.model.startsWith("models/") ? settings.model : `models/${settings.model}`;
    const response = await (dependencies.fetchImpl ?? fetch)(
      `https://generativelanguage.googleapis.com/v1beta/${encodeURI(modelPath)}:generateContent`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": settings.apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: ANALYSIS_SYSTEM_PROMPT }] },
          contents: [{ role: "user", parts: [{ text: JSON.stringify(payload) }] }],
          generationConfig: { responseMimeType: "application/json" },
        }),
      },
    );
    const data: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const message = readPath(data, ["error", "message"]);
      throw new Error(typeof message === "string" ? message : response.statusText);
    }
    const parts = readPath(data, ["candidates", 0, "content", "parts"]);
    const text = Array.isArray(parts)
      ? parts.map((part: unknown) => readPath(part, ["text"])).filter((part): part is string => typeof part === "string" && part.length > 0).join("\n")
      : undefined;
    return { ok: true, payload, analysis: parseDecisionAnalysis(text) };
  } catch (error) {
    return {
      ok: false,
      payload,
      message: error instanceof Error ? error.message : "Gemini analysis failed.",
    };
  }
}

export function parseDecisionAnalysis(text: unknown): DecisionAnalysis {
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("Gemini returned an empty analysis.");
  }
  const fenced = text.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const parsed: unknown = JSON.parse(fenced?.[1] ?? text);
  if (!isRecord(parsed)) {
    throw new Error("Gemini returned an invalid analysis.");
  }
  if (typeof parsed.summary !== "string") {
    throw new Error("Gemini analysis is missing a summary.");
  }
  return {
    summary: parsed.summary,
    journeyInsights: readInsightObjects(parsed.journeyInsights, ["title", "observation"]),
    attentionInsights: readInsightObjects(parsed.attentionInsights, ["productId", "observation"]),
    potentialInfluences: readInsightObjects(parsed.potentialInfluences, ["persuasionType", "observation"]),
    reflection: readStrings(parsed.reflection),
    uncertainty: readStrings(parsed.uncertainty),
  };
}

function readStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function readInsightObjects(value: unknown, requiredFields: readonly string[]): DecisionInsight[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isRecord)
    .filter((item) => requiredFields.every((field) => typeof item[field] === "string"))
    .map((item) => ({
      ...(typeof item.productId === "string" ? { productId: item.productId } : {}),
      ...(typeof item.persuasionType === "string" ? { persuasionType: item.persuasionType } : {}),
      ...(typeof item.title === "string" ? { title: item.title } : {}),
      observation: item.observation as string,
    }));
}

function readPath(value: unknown, path: ReadonlyArray<string | number>): unknown {
  let current = value;
  for (const key of path) {
    if (typeof current !== "object" || current === null) return undefined;
    current = (current as Record<string | number, unknown>)[key];
  }
  return current;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
