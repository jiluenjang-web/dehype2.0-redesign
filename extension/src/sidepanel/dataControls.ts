import { clearAllLocalData, type ClearableStorage, type RemovablePermissions } from "../shared/localData.js";
import { t } from "./i18n.js";

export interface DataControlsOptions {
  root: ParentNode;
  storage: ClearableStorage;
  permissions?: RemovablePermissions;
  /** Called after a successful clear, e.g. to reload the side panel state. */
  onCleared: () => void;
}

/**
 * Wires the "Clear all local data" control. Deletion needs a second, explicit
 * confirmation inside the panel (no browser dialogs) and can be cancelled.
 */
export function initializeDataControls({ root, storage, permissions, onCleared }: DataControlsOptions): void {
  const start = root.querySelector<HTMLButtonElement>("#clear-data-button");
  const confirmBox = root.querySelector<HTMLElement>("#clear-data-confirm");
  const confirm = root.querySelector<HTMLButtonElement>("#clear-data-confirm-button");
  const cancel = root.querySelector<HTMLButtonElement>("#clear-data-cancel");
  const status = root.querySelector<HTMLElement>("#clear-data-status");
  if (!start || !confirmBox || !confirm || !cancel || !status) return;

  const close = (): void => {
    confirmBox.hidden = true;
    start.hidden = false;
  };
  start.addEventListener("click", () => {
    status.textContent = "";
    start.hidden = true;
    confirmBox.hidden = false;
    confirm.focus();
  });
  cancel.addEventListener("click", () => {
    close();
    start.focus();
  });
  confirm.addEventListener("click", () => {
    confirm.disabled = true;
    void clearAllLocalData(storage, permissions).then(({ permissionsRevoked }) => {
      close();
      status.textContent = permissionsRevoked
        ? t("dataCleared", "All Dehype data was deleted from this browser.")
        : t("dataClearedPermissionsKept", "All Dehype data was deleted. Remove AI provider access in chrome://extensions if it is still listed.");
      onCleared();
    }, (error: unknown) => {
      status.textContent = `${t("dataClearFailed", "Could not delete local data.")} ${error instanceof Error ? error.message : String(error)}`;
    }).finally(() => {
      confirm.disabled = false;
    });
  });
}
