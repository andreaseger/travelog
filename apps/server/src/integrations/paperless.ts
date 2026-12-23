import {
  IntegrationError,
  type PaperlessClient,
  type PaperlessDocument,
  type PaperlessQuery,
  type PaperlessTag,
  type PaperlessTask,
} from "./types.ts";

// Paperless-ngx 3.x over its REST API, version 10 (ADR 0008, docs/paperless.md). The token goes
// only to the configured address: redirects are not followed, and no message here ever holds what
// Paperless answered, since that may name documents.

const API_VERSION = 10;
const TIMEOUT_MS = 8000;
const UPLOAD_TIMEOUT_MS = 50_000;
const FIELDS = "id,title,mime_type,page_count,created,added,modified,tags";
/** Images every browser shows; of anything else Paperless has a PDF. */
export const BROWSER_IMAGES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

type Row = {
  id: number;
  title: string;
  mime_type: string | null;
  page_count: number | null;
  created: string | null;
  added: string;
  modified: string;
  tags: number[];
  content?: string;
};
type Ask = Omit<RequestInit, "headers"> & { headers?: Record<string, string> };
type Page<T> = { count: number; next: string | null; results: T[] };
type TagRow = {
  id: number;
  name: string;
  parent: number | null;
  owner?: number | null;
  permissions?: {
    view: { users: number[]; groups: number[] };
    change: { users: number[]; groups: number[] };
  };
};

const toDocument = (row: Row): PaperlessDocument => ({
  id: row.id,
  title: row.title,
  mime: row.mime_type ?? "application/octet-stream",
  pages: row.page_count,
  date: row.created?.slice(0, 10) ?? null,
  tagIds: row.tags,
  added: row.added,
  modified: row.modified,
});
const withText = (row: Row) => ({ ...toDocument(row), text: row.content ?? "" });
const toTag = ({ id, name, parent }: TagRow): PaperlessTag => ({ id, name, parent: parent ?? null });

const REFUSED = "Paperless doesn't accept the token of its Travelog user";
const FORBIDDEN = "The Travelog user in Paperless is missing a right it needs";

function problemOf(res: Response): IntegrationError {
  const { status } = res;
  if (status >= 300 && status < 400)
    return new IntegrationError("PAPERLESS_URL leads to another address: use that one", 502, status);
  if (status === 401) return new IntegrationError(REFUSED, 502, status);
  if (status === 403) return new IntegrationError(FORBIDDEN, 502, status);
  if (status === 406)
    return new IntegrationError("This Paperless is too old: it needs version 3 or later", 502, status);
  return new IntegrationError(`Paperless answered with an error (${status})`, 502, status);
}

export function createPaperless(
  { url, token }: { url: string; token: string },
  fetchFn: typeof fetch = fetch,
): PaperlessClient {
  /** The bare answer. The time limit is for its start: a large file may take longer to come through. */
  async function ask(path: string, init: Ask = {}, timeout = TIMEOUT_MS): Promise<Response> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeout);
    try {
      return await fetchFn(`${url}/api${path}`, {
        ...init,
        redirect: "manual",
        signal: abort.signal,
        headers: {
          accept: `application/json; version=${API_VERSION}`,
          authorization: `Token ${token}`,
          ...init.headers,
        },
      });
    } catch {
      throw new IntegrationError(
        abort.signal.aborted ? "Paperless takes too long to answer" : "Paperless can't be reached",
        503,
      );
    } finally {
      clearTimeout(timer);
    }
  }
  async function json<T>(res: Response): Promise<T> {
    try {
      return (await res.json()) as T;
    } catch {
      throw new IntegrationError("What answers at PAPERLESS_URL isn't Paperless");
    }
  }
  async function get<T>(path: string): Promise<T> {
    const res = await ask(path);
    if (!res.ok) throw problemOf(res);
    return json<T>(res);
  }
  const post = (path: string, method: string, body: unknown) =>
    ask(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  async function list(query: PaperlessQuery, fields: string): Promise<Row[]> {
    if (query.ids?.length === 0) return [];
    const params = new URLSearchParams({
      fields,
      ordering: "-added",
      page_size: String(query.limit),
      truncate_content: "false",
    });
    // `text` takes words as they are, without the syntax of `query`.
    if (query.text !== undefined) params.set("text", query.text);
    if (query.tagId !== undefined) params.set("tags__id__all", String(query.tagId));
    if (query.addedAfter) params.set("added__gt", query.addedAfter);
    if (query.ids) params.set("id__in", query.ids.join());
    return (await get<Page<Row>>(`/documents/?${params}`)).results;
  }

  return {
    async tags() {
      const tags: TagRow[] = [];
      let version: string | null = null;
      for (let page = 1; page <= 20; page++) {
        const res = await ask(`/tags/?page_size=100&page=${page}`);
        if (!res.ok) throw problemOf(res);
        version = res.headers.get("x-version");
        const body = await json<Page<TagRow>>(res);
        if (!Array.isArray(body.results))
          throw new IntegrationError("What answers at PAPERLESS_URL isn't Paperless");
        tags.push(...body.results);
        if (!body.next) break;
      }
      return { tags: tags.map(toTag), version };
    },

    async createTag(name, parent) {
      const main = await get<TagRow>(`/tags/${parent}/?full_perms=true`);
      const none = { users: [], groups: [] };
      const { view = none, change = none } = main.permissions ?? {};
      const owner = main.owner ? [main.owner] : [];
      const res = await post("/tags/", "POST", {
        name,
        parent,
        // 0: Paperless never gives it to a document by itself.
        matching_algorithm: 0,
        set_permissions: {
          view: { users: [...new Set([...owner, ...view.users])], groups: view.groups },
          change: { users: [...new Set([...owner, ...change.users])], groups: change.groups },
        },
      });
      if (res.status === 403) return null;
      if (res.status === 400) return "taken";
      if (!res.ok) throw problemOf(res);
      return toTag(await json<TagRow>(res));
    },

    async renameTag(id, name) {
      const res = await post(`/tags/${id}/`, "PATCH", { name });
      if ([400, 403, 404].includes(res.status)) return false;
      if (!res.ok) throw problemOf(res);
      return true;
    },

    documents: async (query) => (await list(query, FIELDS)).map(toDocument),
    documentsWithText: async (query) => (await list(query, `${FIELDS},content`)).map(withText),

    async document(id) {
      const res = await ask(`/documents/${id}/?fields=${FIELDS},content`);
      if (res.status === 404) return null;
      if (!res.ok) throw problemOf(res);
      return withText(await json<Row>(res));
    },

    async fileSize(id, mime) {
      const meta = await get<{ original_size: number | null; archive_size: number | null }>(
        `/documents/${id}/metadata/`,
      );
      return (BROWSER_IMAGES.has(mime) ? null : meta.archive_size) ?? meta.original_size;
    },

    async file(id, mime) {
      const original = BROWSER_IMAGES.has(mime) ? "?original=true" : "";
      const res = await ask(`/documents/${id}/preview/${original}`, {
        // Not compressed, so that the length it names is the file's.
        headers: { accept: "*/*", "accept-encoding": "identity" },
      });
      if (res.status === 403 || res.status === 404) return null;
      if (!res.ok) throw problemOf(res);
      const size = Number(res.headers.get("content-length"));
      return {
        body: res.body,
        mime: res.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "",
        size: size > 0 ? size : null,
      };
    },

    async upload(file, title, tagIds) {
      const form = new FormData();
      form.set("document", file, file.name);
      form.set("title", title);
      for (const tag of tagIds) form.append("tags", String(tag));
      const res = await ask("/documents/post_document/", { method: "POST", body: form }, UPLOAD_TIMEOUT_MS);
      if (res.status === 400) {
        const said = await json<Record<string, unknown>>(res);
        throw new IntegrationError(
          said.document ? "Paperless doesn't take this kind of file" : "Paperless didn't take the file",
          502,
          400,
        );
      }
      if (!res.ok) throw problemOf(res);
      return json<string>(res);
    },

    async task(id): Promise<PaperlessTask> {
      type Task = {
        status: string;
        result_data: {
          document_id?: number;
          duplicate_of?: number;
          duplicate_in_trash?: boolean;
        } | null;
      };
      const [task] = (await get<Page<Task>>(`/tasks/?task_id=${encodeURIComponent(id)}`)).results;
      if (!task) return { state: "unknown" };
      const { status, result_data: data } = task;
      if (status === "success" && data?.document_id) return { state: "done", documentId: data.document_id };
      if (data?.duplicate_of)
        return {
          state: "duplicate",
          documentId: data.duplicate_of,
          inTrash: data.duplicate_in_trash === true,
        };
      if (status === "success" || status === "failure" || status === "revoked") return { state: "failed" };
      return { state: "reading" };
    },
  };
}
