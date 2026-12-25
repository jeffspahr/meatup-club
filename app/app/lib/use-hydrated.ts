import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

// React uses the server snapshot during hydration and the client snapshot
// once handlers are attached. No subscription is needed after that transition.
export function useHydrated() {
  return useSyncExternalStore(subscribe, () => true, () => false);
}
