import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createMemoryHistory, createRouter } from "@tanstack/react-router";
import { act, cleanup, configure, render, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect } from "bun:test";
import { loadConfig } from "../../server/src/config.ts";
import type { FakeTransitLines } from "../../server/src/integrations/fakes.ts";
import { createIntegrations } from "../../server/src/integrations/index.ts";
import { makeApp } from "../../server/test/helpers.ts";
import { queryClient } from "../src/data/queryClient.ts";
import { NotFound, RouteError } from "../src/features/RouteError.tsx";
import { routeTree } from "../src/routeTree.gen.ts";
import { answer, connect } from "./network.ts";

// The whole web app on the real server, both in this process: a test clicks through a screen in a
// fraction of a second, without a browser or a build. The outside world is made up as in e2e.

configure({
  // Much more than needed: the first screen loads the whole app, on CI with little to run it on.
  asyncUtilTimeout: 5000,
  // The words on the page say more than pages of markup.
  getElementError: (message) =>
    new Error(`${message?.split("\n")[0]}\nOn the page: ${document.body.textContent?.slice(0, 1500)}`),
});

export const PAPERLESS_USER = "paperless@example.com";
const ENV = { E2E: "1", OPEN_DATA: "0", PAPERLESS_USER };

const noNetwork = (async (input: RequestInfo | URL) => {
  throw new Error(`Tests must not use the network: ${input instanceof Request ? input.url : input}`);
}) as unknown as typeof fetch;

type Options = { phone?: boolean; email?: string };

/** Signs someone in on a server of their own, with the demo Trip under way: today is Day 21, in Osaka. */
export async function demoTrip({ phone = false, email = "ana@example.com" }: Options = {}) {
  cleanup();
  queryClient.clear();
  localStorage.clear();
  // The app loads on its own while a test waits, as in a browser; React needn't warn about it.
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });
  (window as unknown as { happyDOM: { setViewport(size: object): void } }).happyDOM.setViewport(
    phone ? { width: 412, height: 839 } : { width: 1440, height: 900 },
  );
  const integrations = createIntegrations(loadConfig(ENV), noNetwork);
  const { app } = makeApp(ENV, {}, integrations);
  connect((request) => app.fetch(request));

  /** Asks the server directly, for what is there before the screen opens and what was saved. */
  const call = async <T = any,>(method: string, path: string, body?: object): Promise<T> => {
    const response = await answer(`/api${path}`, {
      method,
      headers: { "content-type": "application/json" },
      body: body && JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`);
    return JSON.parse(text || "null");
  };
  await call("POST", "/test/login", { email, name: "Ana" });
  const { tripId, today } = await call("POST", "/test/seed");
  const trip = `/trips/${tripId}`;

  let router: ReturnType<typeof start>;
  const start = (path: string) => {
    const created = createRouter({
      routeTree,
      context: { queryClient },
      history: createMemoryHistory({ initialEntries: [path] }),
      defaultErrorComponent: RouteError,
      defaultNotFoundComponent: NotFound,
    });
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={created} />
      </QueryClientProvider>,
    );
    return created;
  };
  /** Opens an address as a fresh page that knows nothing yet: what it shows, the server has. */
  const open = async (path: string) => {
    cleanup();
    queryClient.clear();
    await act(async () => void (router = start(path)));
  };
  const overview = () => call("GET", trip);
  return {
    user: userEvent.setup(),
    /** The made-up source of lines on the map. */
    transit: integrations.transit as FakeTransitLines,
    call,
    trip,
    tripId: tripId as string,
    /** `YYYY-MM-DD`, `days` from today. */
    day: (days = 0) =>
      new Date(Date.parse(`${today}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10),
    open,
    reload: () => open(router.state.location.href),
    overview,
    /** One of its Stops, by the name of its Destination. */
    stop: async (name: string) => {
      const { destinations, stops } = await overview();
      const destination = destinations.find((d: { name: string }) => d.name === name);
      return stops.find((s: { destinationId: string }) => s.destinationId === destination.id);
    },
  };
}

/** Until it is off the page. (An element in `expect` is written out in full at every try, which takes seconds.) */
export const gone = (find: () => Element | null) =>
  waitFor(() => {
    const element = find();
    if (element?.isConnected) throw new Error(`Still on the page: ${element.textContent?.slice(0, 200)}`);
  });

/** Until what is asked of the server is so. */
export const eventually = (check: () => Promise<unknown>, value: unknown) =>
  waitFor(async () => expect(await check()).toEqual(value));
