export const OPEN_SEARCH_EVENT = "interview-stack:open-search";

export function openSearchPalette(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(OPEN_SEARCH_EVENT));
}
