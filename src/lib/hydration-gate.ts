// A redirect thrown while React is still hydrating the server-rendered page
// swaps the router's matches under a boundary that has not hydrated yet, and
// the stale boundary then renders without its match ("match.routeId" on
// undefined, React #520/#422). The access guard therefore waits for its own
// boundary to hydrate before redirecting on a full page load.

let rootHydrated = false;
let guardBoundaryHydrated = false;
const waiters: Array<() => void> = [];

/** Called once the root layout has mounted: later guard runs are in-app navigations. */
export function markRootHydrated(): void {
  rootHydrated = true;
}

/** Called once the guard's own boundary has mounted in the browser. */
export function markGuardBoundaryHydrated(): void {
  guardBoundaryHydrated = true;
  for (const resolve of waiters.splice(0)) resolve();
}

/** True while the document is still being taken over from the server render. */
export function isInitialDocumentLoad(): boolean {
  return typeof window !== "undefined" && !rootHydrated;
}

export function whenGuardBoundaryHydrated(): Promise<void> {
  if (guardBoundaryHydrated) return Promise.resolve();
  return new Promise((resolve) => waiters.push(resolve));
}
