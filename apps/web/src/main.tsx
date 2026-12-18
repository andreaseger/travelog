import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createRouter } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./data/offlineWrites.ts";
import { RouteError } from "./features/RouteError.tsx";
import { queryClient, startOfflineCache } from "./data/queryClient.ts";
import { watchSignOut } from "./data/signOut.ts";
import { routeTree } from "./routeTree.gen.ts";
import "./design/fonts.css";
import "./design/tokens.css";
import "./design/base.css";

const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: "intent",
  defaultErrorComponent: RouteError,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

// The offline copy is restored before the first route loads, so cached Trips show at once.
await startOfflineCache();
watchSignOut();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
