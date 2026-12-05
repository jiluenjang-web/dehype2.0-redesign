import { describe, expect, it, vi } from "vitest";

import {
  appendDecisionEvent,
  DECISION_RETENTION_MS,
  loadDecisionSession,
  pruneExpiredDecisionEvents,
  resetDecisionSession,
} from "./decisionReplayStorage.js";
import { createDecisionEvent } from "../shared/decisionReplay.js";

function createStorage() {
  let value: unknown;
  return {
    get: async () => ({ decisionReplaySession: value }),
    set: async (next: Record<string, unknown>) => {
      value = next.decisionReplaySession;
    },
  };
}

describe("Decision Replay storage", () => {
  it("updates an existing event when its duration is completed", async () => {
    const storage = createStorage();
    const first = createDecisionEvent("PRODUCT_VIEW", 1000, {
      productId: "temu:1",
      product: {
        productId: "temu:1",
        url: "https://www.temu.com/ca/mug-g-1.html",
        name: "Mug",
        viewedAt: 1000,
      },
    });
    const completed = { ...first, leftAt: 5000, durationMs: 4000 };

    await appendDecisionEvent(first, storage);
    const session = await appendDecisionEvent(completed, storage);

    expect(session.events).toHaveLength(1);
    expect(session.events[0]).toMatchObject({
      id: first.id,
      durationMs: 4000,
      leftAt: 5000,
    });
    expect(await loadDecisionSession(storage)).toEqual(session);
  });

  it("does not recreate a cleared view when its late completion arrives", async () => {
    const storage = createStorage();
    const first = createDecisionEvent("PRODUCT_VIEW", 1000, { productId: "shopee:1.2" });
    await appendDecisionEvent(first, storage);
    await resetDecisionSession(storage);
    const session = await appendDecisionEvent({ ...first, leftAt: 5000, durationMs: 4000 }, storage);
    expect(session.events).toEqual([]);
  });

  it("removes events older than the retention window and keeps recent ones", async () => {
    const storage = createStorage();
    const now = 100 * 24 * 60 * 60 * 1000;
    const old = createDecisionEvent("PRODUCT_CLICK", now - DECISION_RETENTION_MS - 1, { productId: "temu:1" });
    const recent = createDecisionEvent("PRODUCT_CLICK", now - 1000, { productId: "temu:2" });
    await appendDecisionEvent(old, storage);
    await appendDecisionEvent(recent, storage);

    const session = await pruneExpiredDecisionEvents(now, storage);
    expect(session.events.map((event) => event.productId)).toEqual(["temu:2"]);
    expect((await loadDecisionSession(storage)).events).toHaveLength(1);
  });

  it("does not rewrite storage when nothing has expired", async () => {
    const storage = createStorage();
    const recent = createDecisionEvent("PRODUCT_CLICK", 5000, { productId: "temu:2" });
    await appendDecisionEvent(recent, storage);
    const set = vi.spyOn(storage, "set");
    await pruneExpiredDecisionEvents(6000, storage);
    expect(set).not.toHaveBeenCalled();
  });
});
