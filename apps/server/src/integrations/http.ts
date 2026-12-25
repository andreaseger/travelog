import { IntegrationError } from "./types.ts";

const TIMEOUT_MS = 8000;

/** JSON request to an outside API; any failure becomes an IntegrationError naming the service. */
export async function fetchJson<T>(
  fetchFn: typeof fetch,
  service: string,
  url: string,
  init: RequestInit = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetchFn(url, { ...init, signal: init.signal ?? AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    throw new IntegrationError(`${service} is unreachable: ${(err as Error).message}`);
  }
  const text = await res.text();
  if (!res.ok) {
    // A proxy's error page says nothing the status doesn't.
    let detail = /^\s*</.test(text) ? "" : text.slice(0, 300).trim();
    try {
      detail = JSON.parse(text).error?.message ?? detail;
    } catch {}
    const seconds = Number(res.headers.get("retry-after") ?? Number.NaN);
    throw new IntegrationError(
      `${service} answered ${res.status}${detail && `: ${detail}`}`,
      502,
      res.status,
      Number.isFinite(seconds) ? seconds * 1000 : undefined,
    );
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new IntegrationError(`${service} sent a response that is not JSON`);
  }
}
