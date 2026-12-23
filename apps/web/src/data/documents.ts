import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { useEffect } from "react";
import { api } from "../lib/api.ts";
import { send } from "./route.ts";

// Documents of a Trip: links to files in the user's Paperless (ADR 0008). What is linked is a normal
// query and there offline; everything that asks Paperless is under "live" and never stored.

const documentsApi = api.api.trips[":tripId"].documents;

export type TripDocuments = InferResponseType<typeof documentsApi.$get, 200>;
export type Document = TripDocuments["documents"][number];
export type DocumentUpload = TripDocuments["uploads"][number];
/** What a Document belongs to; for the whole Trip `ownerId` is the Trip's id. */
export type DocumentOwner = Pick<Document, "ownerType" | "ownerId">;
/** One in Paperless that isn't linked (here). */
export type FoundDocument = InferResponseType<typeof documentsApi.search.$get, 200>[number];
export type DocumentInbox = InferResponseType<typeof documentsApi.inbox.$get, 200>;
export type NewDocument = DocumentInbox["items"][number];
export type OwnerChoice = InferResponseType<typeof documentsApi.owners.$get, 200>[number];

const accessQuery = queryOptions({
  queryKey: ["documents", "access"],
  queryFn: () => send(api.api.documents.access.$get()),
  staleTime: 5 * 60_000,
});

/** Whether this server has Documents, and whether they come from this user's own Paperless. */
export function useDocumentAccess() {
  return useQuery(accessQuery).data ?? { enabled: false, mayChoose: false, maxBytes: 0 };
}

export const documentsQuery = (tripId: string) =>
  queryOptions({
    queryKey: ["trip", tripId, "documents"],
    queryFn: async ({ client }): Promise<TripDocuments> => {
      const { enabled } = await client.ensureQueryData(accessQuery);
      if (!enabled) return { documents: [], uploads: [] };
      return send(documentsApi.$get({ param: { tripId } }));
    },
  });
export const useDocuments = (tripId: string) => useQuery(documentsQuery(tripId));

const READING_EVERY_MS = 2000;

/** Asks how far Paperless is while it is reading an upload; what is done then shows as a Document. */
export function useWatchUploads(tripId: string) {
  const client = useQueryClient();
  const reading = useDocuments(tripId).data?.uploads.filter((u) => !u.problem).length ?? 0;
  const { data } = useQuery({
    queryKey: ["live", "documentUploads", tripId],
    queryFn: () => send(documentsApi.uploads.$get({ param: { tripId } })),
    enabled: reading > 0,
    refetchInterval: READING_EVERY_MS,
    staleTime: 0,
    gcTime: 0,
  });
  const left = data?.filter((u) => !u.problem).length;
  useEffect(() => {
    if (left !== undefined && left !== reading)
      void client.invalidateQueries({ queryKey: documentsQuery(tripId).queryKey });
  }, [client, tripId, left, reading]);
}

/** What Paperless has with these words, or without any what may belong here. */
export function useFindDocuments(tripId: string, owner: DocumentOwner, text: string) {
  const { ownerType, ownerId } = owner;
  const q = text.trim();
  return useQuery({
    queryKey: ["live", "findDocuments", tripId, ownerType, ownerId, q],
    queryFn: (): Promise<FoundDocument[]> =>
      q
        ? send(documentsApi.search.$get({ param: { tripId }, query: { ownerType, ownerId, q } }))
        : send(documentsApi.suggestions.$get({ param: { tripId }, query: { ownerType, ownerId } })),
    enabled: q.length !== 1,
    placeholderData: (before, query) =>
      q && query?.queryKey[4] === ownerId && query.queryKey[5] ? before : undefined,
    gcTime: 60_000,
    retry: false,
  });
}

const inboxKey = (tripId: string) => ["live", "documentInbox", tripId] as const;
const INBOX_EVERY_MS = 5 * 60_000;

/** New documents in Paperless with the travel tag that show in this Trip. */
export function useDocumentInbox(tripId: string, { fresh = false }: { fresh?: boolean } = {}) {
  const { mayChoose } = useDocumentAccess();
  return useQuery({
    queryKey: inboxKey(tripId),
    queryFn: () => send(documentsApi.inbox.$get({ param: { tripId } })),
    enabled: mayChoose,
    // Only while the app is looked at: the interval rests in the background.
    refetchInterval: INBOX_EVERY_MS,
    staleTime: INBOX_EVERY_MS,
    refetchOnMount: fresh ? "always" : true,
    retry: false,
  });
}

/** What a document can be linked to in this Trip. */
export function useDocumentOwners(tripId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["live", "documentOwners", tripId],
    queryFn: () => send(documentsApi.owners.$get({ param: { tripId } })),
    enabled,
  });
}

export function usePaperlessStatus() {
  return useQuery({
    queryKey: ["live", "paperlessStatus"],
    queryFn: () => send(api.api.documents.status.$get()),
    retry: false,
  });
}

export function useDocumentMutations(tripId: string) {
  const client = useQueryClient();
  const onSettled = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: documentsQuery(tripId).queryKey }),
      client.invalidateQueries({ queryKey: ["live", "findDocuments", tripId] }),
      // In every Trip: one that isn't for this Trip may show in another.
      client.invalidateQueries({ queryKey: ["live", "documentInbox"] }),
    ]);
  /** Takes it off the Inbox at once; the answer brings it back if that didn't work. */
  const takeOut = (paperlessId: number) =>
    client.setQueryData<DocumentInbox>(
      inboxKey(tripId),
      (inbox) => inbox && { ...inbox, items: inbox.items.filter((i) => i.paperlessId !== paperlessId) },
    );
  const link = useMutation({
    mutationFn: (json: DocumentOwner & { paperlessId: number }) =>
      send(documentsApi.$post({ param: { tripId }, json })),
    onSuccess: (_link, { paperlessId }) => takeOut(paperlessId),
    onSettled,
  });
  const remove = useMutation({
    mutationFn: (id: string) => send(documentsApi[":id"].$delete({ param: { tripId, id } })),
    onSettled,
  });
  const restore = useMutation({
    mutationFn: (id: string) => send(documentsApi[":id"].restore.$post({ param: { tripId, id } })),
    onSettled,
  });
  const upload = useMutation({
    mutationFn: ({ file, title, ...owner }: DocumentOwner & { file: File; title: string }) =>
      send(documentsApi.uploads.$post({ param: { tripId }, form: { ...owner, title, file } })),
    onSettled,
  });
  const forgetUpload = useMutation({
    mutationFn: (id: string) => send(documentsApi.uploads[":id"].$delete({ param: { tripId, id } })),
    onSettled,
  });
  const dismissed = documentsApi.dismissed[":paperlessId"];
  const dismiss = useMutation({
    mutationFn: (id: number) => send(dismissed.$put({ param: { tripId, paperlessId: String(id) } })),
    onMutate: takeOut,
    onSettled,
  });
  const undismiss = useMutation({
    mutationFn: (id: number) => send(dismissed.$delete({ param: { tripId, paperlessId: String(id) } })),
    onSettled,
  });
  return { link, remove, restore, upload, forgetUpload, dismiss, undismiss };
}
