import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { useToast } from "../components/Toast.tsx";
import { colour } from "../design/tokens.ts";
import { api } from "../lib/api.ts";
import { sessionQuery } from "../lib/auth.ts";
import { queryClient } from "./queryClient.ts";
import { send } from "./route.ts";

// How the app looks to the signed-in person: theme, and Stops in ink or in colour. The server keeps
// it, so it is the same on every device. This device has a copy in localStorage, which the script in
// index.html puts on <html> before anything is drawn, also offline.

export type LookSettings = InferResponseType<typeof api.api.me.look.$get, 200>;

/** Also read by the script in index.html. */
const KEY = "travelog:look";
const usual: LookSettings = { theme: "system", stopsLook: "monochrome" };

export const lookQuery = queryOptions({
  queryKey: ["me", "look"],
  queryFn: () => send(api.api.me.look.$get()),
});

function savedLook(): LookSettings {
  try {
    return { ...usual, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<LookSettings>) };
  } catch {
    return usual;
  }
}

/** What a Share link shows is the same for everyone: Stops in ink. */
const isShared = () => window.location.pathname.startsWith("/share/");

function apply({ theme, stopsLook }: LookSettings) {
  const { dataset } = document.documentElement;
  if (theme === "system") delete dataset.theme;
  else dataset.theme = theme;
  if (stopsLook === "coloured" && !isShared()) dataset.stops = "coloured";
  else delete dataset.stops;
  // The bar of the browser or the phone around the app.
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'))
    meta.content =
      colour[theme === "system" ? (meta.media.includes("dark") ? "dark" : "light") : theme].ground;
}

function keep(look: LookSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(look));
  } catch {
    // Storage blocked: the look then comes with the first answer of the server.
  }
  apply(look);
}

/** Signing out: this device goes back to the usual look. */
export function forgetLook() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: nothing was kept.
  }
}

/** Call once at start-up: the kept look now, and the server's as soon as it is known. */
export function watchLook() {
  apply(savedLook());
  queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.action.type !== "success") return;
    const [first, second] = event.query.queryKey;
    if (first === sessionQuery.queryKey[0] && event.query.state.data)
      void queryClient.prefetchQuery(lookQuery);
    if (first === "me" && second === "look") keep(event.query.state.data as LookSettings);
  });
}

export function useLookSettings(): LookSettings {
  return useQuery(lookQuery).data ?? savedLook();
}

/** Changes the look; it shows at once. */
export function useSetLook() {
  const client = useQueryClient();
  const toast = useToast();
  const { queryKey } = lookQuery;
  return useMutation({
    mutationFn: (json: Partial<LookSettings>) => send(api.api.me.look.$patch({ json })),
    onMutate: async (json) => {
      await client.cancelQueries({ queryKey });
      const before = client.getQueryData(queryKey) ?? savedLook();
      client.setQueryData(queryKey, { ...before, ...json });
      return { before };
    },
    onSuccess: () => toast.show({ message: "Appearance saved" }),
    onError: (error: Error, _json, context) => {
      if (context) client.setQueryData(queryKey, context.before);
      toast.show({ message: error.message });
    },
    onSettled: () => client.invalidateQueries({ queryKey }),
  });
}
