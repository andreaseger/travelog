import type { QueryClient } from "@tanstack/react-query";
import { Outlet, createRootRouteWithContext } from "@tanstack/react-router";
import { ToastProvider } from "../components/Toast.tsx";
import { AppUpdate } from "../features/AppUpdate.tsx";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: () => (
    <ToastProvider>
      <AppUpdate />
      <Outlet />
    </ToastProvider>
  ),
});
