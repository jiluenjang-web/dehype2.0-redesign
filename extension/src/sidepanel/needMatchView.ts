import type { NeedMatchItem, NeedMatchStatus } from "../shared/needMatch.js";
import { t } from "./i18n.js";

export function matchStatusLabel(matchStatus: NeedMatchStatus): string {
  switch (matchStatus) {
    case "matched": return t("match_matched", "matched");
    case "mismatched": return t("match_mismatched", "mismatched");
    case "unknown": return t("match_unknown", "unknown");
  }
}

/** DOM builders for Need Match results. All text is set with textContent. */

export function createAssessmentList(title: string, items: NeedMatchItem[]): HTMLUListElement {
  const list = document.createElement("ul");
  list.className = "assessment-list";
  if (items.length === 0) list.append(createAssessmentRow(title, "unknown"));
  else for (const item of items) list.append(createAssessmentRow(item.requirement, item.status, item.explanation));
  return list;
}

export function createAssessmentRow(label: string, matchStatus: NeedMatchStatus, explanation?: string): HTMLLIElement {
  const item = document.createElement("li");
  item.className = "assessment-row";
  item.dataset.matchStatus = matchStatus;
  item.setAttribute("aria-label", `${label}: ${matchStatusLabel(matchStatus)}`);
  const icon = document.createElement("span");
  icon.className = "assessment-icon";
  icon.textContent = matchStatus === "matched" ? "✓" : matchStatus === "mismatched" ? "✕" : "?";
  icon.dataset.matchStatus = matchStatus;
  icon.setAttribute("aria-hidden", "true");
  const text = document.createElement("span");
  text.className = "assessment-label";
  text.textContent = label;
  if (explanation) {
    const detail = document.createElement("small");
    detail.className = "assessment-explanation";
    detail.textContent = explanation;
    text.append(detail);
  }
  item.append(icon, text);
  return item;
}

export function setMatchStatus(element: HTMLElement, matchStatus: NeedMatchStatus): void {
  element.textContent = matchStatusLabel(matchStatus);
  element.dataset.matchStatus = matchStatus;
}

export function compactProductName(productName: string): string {
  const compacted = productName.replace(/\b2D\s+Flat\s+Printing\b/gi, " ").replace(/\b2D\s+Flat\b/gi, " ").replace(/\bWomen's\b/gi, " ").replace(/\bLadies\b/gi, " ").replace(/\bElegant\s+Comfortable\b/gi, " ").replace(/\bDoll\s+Shirt\b/gi, " ").replace(/\bChic\b/gi, " ").replace(/\bTop\s+Fun\b/gi, " ").replace(/\bPattern\s+Design\b/gi, " ").replace(/\bMulticolor\s+Casual\s+Party\s+Travel\s+Birthday\b/gi, " ").replace(/\b(3\/4\s+Sleeve)\s+\1\b/gi, "$1").replace(/[,\s]+/g, " ").trim();
  return (compacted || productName).split(/\s+/).filter(Boolean).slice(0, 7).join(" ");
}
