import { beforeEach, describe, expect, it, vi } from "vitest";

describe("hydration gate for the access guard", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("holds a full-page-load redirect until the guard boundary has hydrated", async () => {
    const gate = await import("@/lib/hydration-gate");
    expect(gate.isInitialDocumentLoad()).toBe(true);
    let released = false;
    const waiting = gate.whenGuardBoundaryHydrated().then(() => {
      released = true;
    });
    await Promise.resolve();
    expect(released).toBe(false);
    gate.markGuardBoundaryHydrated();
    await waiting;
    expect(released).toBe(true);
  });

  it("does not wait on in-app navigations once the root layout has mounted", async () => {
    const gate = await import("@/lib/hydration-gate");
    gate.markRootHydrated();
    expect(gate.isInitialDocumentLoad()).toBe(false);
  });

  it("resolves immediately once the boundary is already hydrated", async () => {
    const gate = await import("@/lib/hydration-gate");
    gate.markGuardBoundaryHydrated();
    await expect(gate.whenGuardBoundaryHydrated()).resolves.toBeUndefined();
  });
});
