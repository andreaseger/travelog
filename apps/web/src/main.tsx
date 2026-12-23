import "./lib/randomUuid.ts";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createRouter } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./data/offlineWrites.ts";
import { shouldPersistWrite } from "./data/offline.ts";
import { NotFound, RouteError } from "./features/RouteError.tsx";
import { onTripGone, queryClient, startOfflineCache } from "./data/queryClient.ts";
import { watchLook } from "./data/look.ts";
import { watchSession } from "./data/session.ts";
import { routeTree } from "./routeTree.gen.ts";
import "./design/fonts.css";
import "./design/tokens.css";
import "./design/base.css";

const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: "intent",
  defaultErrorComponent: RouteError,
  defaultNotFoundComponent: NotFound,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

onTripGone(() => void router.invalidate());
watchLook();
// The offline copy is restored before the first route loads, so cached Trips show at once.
await startOfflineCache({ shouldPersistWrite });
watchSession();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
