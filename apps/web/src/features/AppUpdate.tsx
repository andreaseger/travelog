import { useEffect } from "react";
import { useRegisterSW } from "virtual:pwa-register/react";
import { useToast } from "../components/Toast.tsx";

const HOUR = 60 * 60 * 1000;

/**
 * Registers the service worker and, when a new version is waiting, offers to reload into it.
 * An installed app can stay open for days, so it also checks for a new version every hour.
 */
export function AppUpdate() {
  const toast = useToast();
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW: (_url, registration) => {
      if (registration) setInterval(() => void registration.update(), HOUR);
    },
  });
  useEffect(() => {
    if (!needRefresh) return;
    const id = toast.show({
      message: "A new version is ready",
      icon: "system_update",
      action: { label: "Reload", onAction: () => void updateServiceWorker(true) },
      duration: Infinity,
    });
    return () => toast.dismiss(id);
  }, [needRefresh, toast, updateServiceWorker]);
  return null;
}
