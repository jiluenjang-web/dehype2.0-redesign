import {
  createDecisionSession,
  isDecisionEvent,
  isDecisionSession,
  type DecisionEvent,
  type DecisionSession,
} from "../shared/decisionReplay.js";

export const DECISION_REPLAY_KEY = "decisionReplaySession";
export const MAX_DECISION_EVENTS = 500;
/** Replay events older than this are removed from the device. */
export const DECISION_RETENTION_DAYS = 30;
export const DECISION_RETENTION_MS = DECISION_RETENTION_DAYS * 24 * 60 * 60 * 1000;

/** The subset of `chrome.storage.StorageArea` this module needs; replaceable in tests. */
export interface ReplayStorage {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<unknown>;
}

function localStorageArea(): ReplayStorage {
  return chrome.storage.local;
}

export async function loadDecisionSession(storage: ReplayStorage = localStorageArea()): Promise<DecisionSession> {
  const stored = await storage.get(DECISION_REPLAY_KEY);
  const value = stored?.[DECISION_REPLAY_KEY];
  if (isDecisionSession(value)) return value;
  const session = createDecisionSession();
  await storage.set({ [DECISION_REPLAY_KEY]: session });
  return session;
}

export async function appendDecisionEvent(
  event: DecisionEvent | Record<string, unknown>,
  storage: ReplayStorage = localStorageArea(),
): Promise<DecisionSession> {
  if (!isDecisionEvent(event)) throw new Error("Invalid Decision Replay event.");
  const session = await loadDecisionSession(storage);
  const existingIndex = session.events.findIndex((candidate) => candidate.id === event.id);
  if (existingIndex >= 0) {
    const events = [...session.events];
    const previous = events[existingIndex]!;
    if (previous.durationMs !== undefined && event.durationMs === undefined) return session;
    events[existingIndex] = previous.durationMs !== undefined && event.durationMs !== undefined &&
      previous.durationMs < event.durationMs
      ? withTiming(event, previous)
      : event;
    const next = { ...session, events };
    await storage.set({ [DECISION_REPLAY_KEY]: next });
    return next;
  }
  if (event.action === "PRODUCT_VIEW" && event.durationMs !== undefined) return session;
  const next: DecisionSession = {
    ...session,
    events: [...session.events, event].slice(-MAX_DECISION_EVENTS),
  };
  // A new event reopens an ended session.
  delete next.endedAt;
  await storage.set({ [DECISION_REPLAY_KEY]: next });
  return next;
}

function withTiming(event: DecisionEvent, previous: DecisionEvent): DecisionEvent {
  const next: DecisionEvent = { ...event };
  if (previous.durationMs !== undefined) next.durationMs = previous.durationMs;
  else delete next.durationMs;
  if (previous.leftAt !== undefined) next.leftAt = previous.leftAt;
  else delete next.leftAt;
  return next;
}

export async function endDecisionSession(storage: ReplayStorage = localStorageArea()): Promise<DecisionSession> {
  const session = await loadDecisionSession(storage);
  const next = { ...session, endedAt: Date.now() };
  await storage.set({ [DECISION_REPLAY_KEY]: next });
  return next;
}

export async function resetDecisionSession(storage: ReplayStorage = localStorageArea()): Promise<DecisionSession> {
  const session = createDecisionSession();
  await storage.set({ [DECISION_REPLAY_KEY]: session });
  return session;
}

/**
 * Removes events recorded before the retention window. Only rewrites storage
 * when something was actually removed.
 */
export async function pruneExpiredDecisionEvents(
  now = Date.now(),
  storage: ReplayStorage = localStorageArea(),
  retentionMs = DECISION_RETENTION_MS,
): Promise<DecisionSession> {
  const session = await loadDecisionSession(storage);
  const cutoff = now - retentionMs;
  const events = session.events.filter((event) => event.timestamp >= cutoff);
  if (events.length === session.events.length) return session;
  const next: DecisionSession = { ...session, events, startedAt: Math.max(session.startedAt, cutoff) };
  await storage.set({ [DECISION_REPLAY_KEY]: next });
  return next;
}

export async function finishDecisionViewsForTab(
  tabId: number,
  leftAt = Date.now(),
  storage: ReplayStorage = localStorageArea(),
): Promise<DecisionSession> {
  const session = await loadDecisionSession(storage);
  let changed = false;
  const events = session.events.map((event) => {
    if (event.action !== "PRODUCT_VIEW" || event.tabId !== tabId || event.durationMs !== undefined) {
      return event;
    }
    changed = true;
    return { ...event, leftAt, durationMs: Math.max(0, leftAt - event.timestamp) };
  });
  if (!changed) return session;
  const next = { ...session, events };
  await storage.set({ [DECISION_REPLAY_KEY]: next });
  return next;
}
