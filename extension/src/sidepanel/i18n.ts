/**
 * Thin wrapper around `chrome.i18n`. Messages live in `extension/_locales`.
 * The English text in the markup and in code is the fallback, so the UI still
 * works where `chrome.i18n` is unavailable (tests, the offline reviewer).
 * Placeholders use `{0}`, `{1}` … and are filled here, not by Chrome.
 */
export function t(key: string, fallback: string, ...values: Array<string | number>): string {
  let message = "";
  try {
    message = globalThis.chrome?.i18n?.getMessage?.(key) ?? "";
  } catch {
    // Some extension contexts throw while the extension reloads.
  }
  return fill(message || fallback, values);
}

function fill(template: string, values: Array<string | number>): string {
  return template.replace(/\{(\d+)\}/g, (match, index: string) => {
    const value = values[Number(index)];
    return value === undefined ? match : String(value);
  });
}

/** BCP 47 tag of the message catalog Chrome actually selected. */
export function uiLanguage(): string {
  return t("localeTag", "en");
}

/**
 * Replaces text of elements marked with `data-i18n="key"` and attributes listed
 * in `data-i18n-attr="attribute:key;attribute:key"`. Text is always set with
 * `textContent`, never parsed as HTML.
 */
export function localizeDocument(root: Document = document): void {
  for (const element of root.querySelectorAll<HTMLElement>("[data-i18n]")) {
    const key = element.dataset.i18n;
    if (key) element.textContent = t(key, element.textContent ?? "");
  }
  for (const element of root.querySelectorAll<HTMLElement>("[data-i18n-attr]")) {
    for (const pair of (element.dataset.i18nAttr ?? "").split(";")) {
      const [attribute, key] = pair.split(":").map((part) => part.trim());
      if (attribute && key) element.setAttribute(attribute, t(key, element.getAttribute(attribute) ?? ""));
    }
  }
  root.documentElement.lang = uiLanguage();
}
