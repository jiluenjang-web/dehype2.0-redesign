import { describe, expect, it, vi } from "vitest";
import { initializeDataControls } from "./dataControls";

function mount() {
  document.body.innerHTML = `
    <button id="clear-data-button" type="button">Clear all local data</button>
    <div id="clear-data-confirm" hidden>
      <button id="clear-data-confirm-button" type="button">Delete everything</button>
      <button id="clear-data-cancel" type="button">Cancel</button>
    </div>
    <p id="clear-data-status"></p>`;
  const get = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
  return {
    start: get<HTMLButtonElement>("#clear-data-button"),
    confirmBox: get("#clear-data-confirm"),
    confirm: get<HTMLButtonElement>("#clear-data-confirm-button"),
    cancel: get<HTMLButtonElement>("#clear-data-cancel"),
    status: get("#clear-data-status"),
  };
}

describe("data controls", () => {
  it("asks for an in-panel confirmation before deleting anything", async () => {
    const ui = mount();
    const storage = { clear: vi.fn(async () => undefined) };
    const onCleared = vi.fn();
    initializeDataControls({ root: document, storage, onCleared });

    ui.start.click();
    expect(ui.confirmBox.hidden).toBe(false);
    expect(document.activeElement).toBe(ui.confirm);
    expect(storage.clear).not.toHaveBeenCalled();

    ui.cancel.click();
    expect(ui.confirmBox.hidden).toBe(true);
    expect(storage.clear).not.toHaveBeenCalled();

    ui.start.click();
    ui.confirm.click();
    await vi.waitFor(() => expect(onCleared).toHaveBeenCalledOnce());
    expect(storage.clear).toHaveBeenCalledOnce();
    expect(ui.status.textContent).toContain("deleted");
    expect(ui.confirmBox.hidden).toBe(true);
  });

  it("reports a failure and keeps the panel usable", async () => {
    const ui = mount();
    const storage = { clear: vi.fn(async () => { throw new Error("quota"); }) };
    const onCleared = vi.fn();
    initializeDataControls({ root: document, storage, onCleared });
    ui.start.click();
    ui.confirm.click();
    await vi.waitFor(() => expect(ui.status.textContent).toContain("quota"));
    expect(onCleared).not.toHaveBeenCalled();
    expect(ui.confirm.disabled).toBe(false);
  });
});
