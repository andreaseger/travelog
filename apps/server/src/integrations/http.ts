import { IntegrationError } from "./types.ts";

const TIMEOUT_MS = 8000;

/** The words of an error page (Overpass explains itself in HTML), any other text as it is. */
function plainText(body: string) {
  if (!/^\s*</.test(body)) return body;
  return body
    .slice(0, 20_000)
    .replace(/<(head|style|script)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^<>]*>/g, " ")
    .replace(/\s+/g, " ");
}

/** JSON request to an outside API; any failure becomes an IntegrationError naming the service. */
export async function fetchJson<T>(
  fetchFn: typeof fetch,
  service: string,
  url: string,
  init: RequestInit = {},
): Promise<T> {
  let res: Response;
  let text: string;
  try {
    res = await fetchFn(url, { ...init, signal: init.signal ?? AbortSignal.timeout(TIMEOUT_MS) });
    text = await res.text();
  } catch (err) {
    throw new IntegrationError(`${service} is unreachable: ${(err as Error).message}`);
  }
  if (!res.ok) {
    let detail = plainText(text).slice(0, 300).trim();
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
