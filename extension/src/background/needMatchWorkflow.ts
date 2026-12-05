import { analyzeNeedMatch, type ProviderFetch } from "./aiProvider.js";
import { loadAiSettings, type StorageAreaLike } from "../shared/aiSettings.js";
import {
  saveNeedMatchAnalysis,
  saveNeedMatchAnalysisIfCurrent,
  type NeedMatchAnalysisState,
  type NeedMatchStorage,
} from "../shared/needMatch.js";
import type { ProductInfoValueOnly } from "../shared/productInfo.js";
import { applyTaiwanNeedMatchModel, evaluateTaiwanNeedMatch } from "../shared/taiwanNeedMatch.js";
import { loadUserNeed, type UserNeedStorage } from "../shared/userNeed.js";

const MISSING_USER_NEED_MESSAGE =
  "Save your user needs in the Side Panel before running Need Match Analysis.";

type WorkflowStorage = StorageAreaLike & UserNeedStorage & NeedMatchStorage;

interface NeedMatchWorkflowOptions {
  productValues: ProductInfoValueOnly;
  storage: WorkflowStorage;
  fetchImpl?: ProviderFetch;
  createAnalysisId?: () => string;
}

export async function runNeedMatchWorkflow({
  productValues,
  storage,
  fetchImpl = fetch,
  createAnalysisId = () => crypto.randomUUID(),
}: NeedMatchWorkflowOptions): Promise<NeedMatchAnalysisState> {
  const analysisId = createAnalysisId();
  await trySaveAnalysis(storage, { state: "analyzing", analysisId });

  try {
    const userNeed = await loadUserNeed(storage);
    if (!userNeed) {
      throw new Error(MISSING_USER_NEED_MESSAGE);
    }

    // The deterministic result is always available, so Need Match works
    // without an AI provider. A configured model may only fill requirements
    // that the on-device rules leave unknown; the budget stays deterministic.
    const local = evaluateTaiwanNeedMatch({
      name: productValues.name ?? "",
      price: productValues.currentPrice,
      description: productValues.description,
      marketplace: true,
    }, userNeed);

    const settings = await loadAiSettings(storage).catch(() => null);
    if (settings?.state !== "remote") {
      const success = { state: "success", analysisId, result: local, source: "local" } as const;
      await tryFinishAnalysis(storage, success);
      return success;
    }

    let success: Extract<NeedMatchAnalysisState, { state: "success" }>;
    try {
      // Budget and prices are judged on-device; the model only needs the
      // wording to check the saved criteria (data minimization).
      const model = await analyzeNeedMatch({
        settings,
        productValues: {
          ...(productValues.name !== undefined && { name: productValues.name }),
          ...(productValues.description !== undefined && { description: productValues.description }),
        },
        userNeed: { ...userNeed, minBudget: null, maxBudget: null },
        fetchImpl,
      });
      success = { state: "success", analysisId, result: applyTaiwanNeedMatchModel(local, model), source: "model" };
    } catch (error) {
      success = {
        state: "success",
        analysisId,
        result: local,
        source: "local",
        notice: `AI provider unavailable, showing the on-device result. ${errorMessage(error)}`.slice(0, 300),
      };
    }
    await tryFinishAnalysis(storage, success);
    return success;
  } catch (error) {
    const failure = {
      state: "error",
      analysisId,
      message: errorMessage(error),
    } as const;
    await tryFinishAnalysis(storage, failure);
    return failure;
  }
}

async function trySaveAnalysis(
  storage: WorkflowStorage,
  state: NeedMatchAnalysisState,
): Promise<void> {
  try {
    await saveNeedMatchAnalysis(storage, state);
  } catch {
    // Need Match persistence failures are returned through the final state.
  }
}

async function tryFinishAnalysis(
  storage: WorkflowStorage,
  state: Extract<NeedMatchAnalysisState, { state: "success" | "error" }>,
): Promise<void> {
  try {
    await saveNeedMatchAnalysisIfCurrent(storage, state);
  } catch {
    // The caller only needs an acknowledgement; stale writes are intentionally ignored.
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
