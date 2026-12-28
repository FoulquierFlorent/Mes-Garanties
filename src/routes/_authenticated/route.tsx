import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  isInitialDocumentLoad,
  markGuardBoundaryHydrated,
  whenGuardBoundaryHydrated,
} from "@/lib/hydration-gate";

// Renders nothing, exactly like the absent fallback it replaces; it only
// reports that this route's boundary is hydrated.
function GuardBoundaryMarker() {
  useEffect(() => {
    markGuardBoundaryHydrated();
  }, []);
  return null;
}

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const initialDocumentLoad = isInitialDocumentLoad();
    const { data } = await supabase.auth.getUser();
    if (!data.user) {
      // Nothing protected renders or loads while waiting: the guard has not passed.
      if (initialDocumentLoad) await whenGuardBoundaryHydrated();
      throw redirect({ to: "/auth", replace: true });
    }
  },
  pendingComponent: GuardBoundaryMarker,
  // Infinity keeps the router's pending timing as it was without a fallback.
  pendingMs: Infinity,
  component: () => <Outlet />,
});
