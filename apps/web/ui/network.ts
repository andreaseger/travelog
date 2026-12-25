/** What the app's requests reach: the server of the running test. */
let server: ((request: Request) => Response | Promise<Response>) | undefined;
let cookies = new Map<string, string>();

/** Connects the app to a server, as a browser without cookies. */
export function connect(to: typeof server) {
  server = to;
  cookies = new Map();
}

/** Stands in for `fetch`: hands the request to the server in this process and keeps its cookies. */
export async function answer(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(
    input instanceof Request ? input : new URL(String(input), location.origin),
    init,
  );
  if (!server || new URL(request.url).origin !== location.origin)
    throw new TypeError(`Failed to fetch ${request.url}: tests have no network`);
  if (cookies.size) request.headers.set("cookie", [...cookies].map(([k, v]) => `${k}=${v}`).join("; "));
  request.headers.set("origin", location.origin);
  const response = await server(request);
  for (const cookie of response.headers.getSetCookie()) {
    const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie)!;
    if (/max-age=0/i.test(cookie)) cookies.delete(name!);
    else cookies.set(name!, value!);
  }
  return response;
}
