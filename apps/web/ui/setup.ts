import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { plugin } from "bun";
import { mock, setDefaultTimeout } from "bun:test";
import { answer } from "./network.ts";

// Loaded before every test here (bunfig.toml): a page without a browser, for the web app to render
// into. No layout and no CSS: what depends on those, or on a real browser, is an e2e test.

setDefaultTimeout(20_000);

// The server runs in the same process and needs Bun's own of these, not the simulated page's.
const own = {
  Request: globalThis.Request,
  Response: globalThis.Response,
  Headers: globalThis.Headers,
  FormData: globalThis.FormData,
  Blob: globalThis.Blob,
  File: globalThis.File,
  URL: globalThis.URL,
  URLSearchParams: globalThis.URLSearchParams,
  AbortController: globalThis.AbortController,
  AbortSignal: globalThis.AbortSignal,
  ReadableStream: globalThis.ReadableStream,
  WritableStream: globalThis.WritableStream,
  TransformStream: globalThis.TransformStream,
  TextEncoder: globalThis.TextEncoder,
  TextDecoder: globalThis.TextDecoder,
  crypto: globalThis.crypto,
  performance: globalThis.performance,
};
GlobalRegistrator.register({ url: "http://localhost:3000/" });
// Bun's own can't read a <form>.
const PageFormData = globalThis.FormData;
class FormDataOfForm extends own.FormData {
  constructor(form?: HTMLFormElement) {
    super();
    if (form) for (const [name, value] of new PageFormData(form)) this.append(name, value as string);
  }
}
// In place before the app loads, as the sign-in client takes `fetch` along when it is imported.
for (const [name, value] of Object.entries({ ...own, FormData: FormDataOfForm, fetch: answer }))
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

// What the app calls and the simulated page lacks; none of it changes what a test can see.
Object.assign(document, { fonts: { ready: Promise.resolve(), add: () => {}, load: async () => [] } });
for (const name of ["showPopover", "hidePopover", "scrollIntoView", "setPointerCapture"] as const)
  if (!(name in HTMLElement.prototype)) Object.assign(HTMLElement.prototype, { [name]: () => {} });

const classNames = new Proxy({}, { get: (_, name) => (typeof name === "string" ? name : undefined) });
plugin({
  name: "css",
  setup(build) {
    build.onLoad({ filter: /\.css$/ }, ({ path }) => ({
      loader: "object",
      exports: path.endsWith(".module.css") ? { default: classNames } : {},
    }));
  },
});
// Vite makes these: the address of a file.
plugin({
  name: "url",
  setup(build) {
    build.onLoad({ filter: /\?url$/ }, ({ path }) => ({
      loader: "object",
      exports: { default: path.slice(0, -"?url".length) },
    }));
  },
});
// Made by the build; there is no service worker here.
void mock.module("virtual:pwa-register/react", () => ({
  useRegisterSW: () => ({ needRefresh: [false], updateServiceWorker: () => {} }),
}));
