import { useSyncExternalStore } from "react";

// The header's tone, kept outside React: the night hero of the page sets it,
// and the header and its menu, which are not the hero's children, read it. It
// is night on the server and on every page with no night hero (C3.13).
export type HeaderTone = "night" | "day";

let tone: HeaderTone = "night";
const listeners = new Set<() => void>();

export function setHeaderTone(next: HeaderTone) {
  if (next === tone) return;
  tone = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useHeaderTone() {
  return useSyncExternalStore<HeaderTone>(
    subscribe,
    () => tone,
    () => "night",
  );
}
