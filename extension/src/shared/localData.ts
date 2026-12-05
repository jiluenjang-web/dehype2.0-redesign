import { revokeUnusedProviderPermissions } from "./aiSettings.js";

/** Storage that can be emptied in one call (e.g. `chrome.storage.local`). */
export interface ClearableStorage {
  clear(): Promise<void>;
}

/** Permission API subset used to drop optional AI provider host access. */
export interface RemovablePermissions {
  remove(permissions: { origins: string[] }): Promise<boolean>;
}

export interface ClearLocalDataResult {
  /** False when Chrome refused to drop optional provider permissions. */
  permissionsRevoked: boolean;
}

/**
 * Deletes everything Dehype keeps in extension storage: AI settings and the
 * API key, User Need, Need Match results and Decision Replay. Optional AI
 * provider host permissions are revoked as well, so a later AI setup asks again.
 */
export async function clearAllLocalData(
  storage: ClearableStorage,
  permissions?: RemovablePermissions,
): Promise<ClearLocalDataResult> {
  await storage.clear();
  if (!permissions) return { permissionsRevoked: true };
  try {
    await revokeUnusedProviderPermissions(permissions);
    return { permissionsRevoked: true };
  } catch {
    return { permissionsRevoked: false };
  }
}
