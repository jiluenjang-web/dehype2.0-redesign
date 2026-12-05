import { describe, expect, it, vi } from "vitest";
import { PROVIDER_ORIGINS } from "./aiSettings";
import { clearAllLocalData } from "./localData";

describe("clearAllLocalData", () => {
  it("empties extension storage and revokes every optional AI provider origin", async () => {
    const storage = { clear: vi.fn(async () => undefined) };
    const permissions = { remove: vi.fn(async () => true) };
    await expect(clearAllLocalData(storage, permissions)).resolves.toEqual({ permissionsRevoked: true });
    expect(storage.clear).toHaveBeenCalledOnce();
    expect(permissions.remove).toHaveBeenCalledWith({ origins: Object.values(PROVIDER_ORIGINS) });
  });

  it("still clears storage when Chrome refuses to remove permissions", async () => {
    const storage = { clear: vi.fn(async () => undefined) };
    const permissions = { remove: vi.fn(async () => { throw new Error("busy"); }) };
    await expect(clearAllLocalData(storage, permissions)).resolves.toEqual({ permissionsRevoked: false });
    expect(storage.clear).toHaveBeenCalledOnce();
  });

  it("propagates a storage failure so the UI can report it", async () => {
    const storage = { clear: vi.fn(async () => { throw new Error("quota"); }) };
    await expect(clearAllLocalData(storage)).rejects.toThrow("quota");
  });
});
