import { type Db, schema } from "@travelog/domain/db";
import { bestMatch, type DocumentReason, matchDocument, usableRef } from "@travelog/domain/rules";
import type { DocumentOwner } from "@travelog/domain/schema";
import { and, asc, eq, gt, isNull, lt } from "drizzle-orm";
import type { Principal } from "../auth/principal.ts";
import type { Config } from "../config.ts";
import {
  IntegrationError,
  type PaperlessClient,
  type PaperlessDocument,
  type PaperlessTag,
} from "../integrations/types.ts";
import { type Ctx, DomainError, must, notFound, type Q, recordSnapshot } from "./core.ts";
import { activeLink, ownerIsThere, ownersOf, type OwnerRef } from "./document-owners.ts";
import { ownIdea } from "./idea-rows.ts";
import { getTrip, listTrips } from "./trips.ts";

// Documents (ADR 0008). They live in the user's Paperless; a row in `document` links one to a Stay,
// a Leg Option, an Idea or the Trip. Two rules hold everywhere here:
// - Every member of a Trip may see and open what is linked to it, by the id of the link, never by
//   the id in Paperless.
// - Only the user named by PAPERLESS_USER gets to know what else is in Paperless: searching,
//   suggestions, the Inbox and linking go through `mustChoose`.
// The callers have already checked that the user is a member of the Trip.

const MAIN = "main";
/** One answer of Paperless serves everyone who asks for the Inbox in this time. */
const FRESH_MS = 20_000;
const FIRST_PAUSE_MS = 15_000;
const LONGEST_PAUSE_MS = 10 * 60_000;
const INBOX_LIMIT = 100;
/** How long a removed link can be brought back. */
const UNDO_MS = 60 * 60_000;
const UPLOAD_FORGOTTEN_MS = 10 * 60_000;
const DAY = 86_400_000;

type TextDocument = PaperlessDocument & { text: string };

/** Repeated calls with a key share the one that is still running. */
function shareRunning() {
  const running = new Map<string, Promise<unknown>>();
  return <T>(key: string, run: () => Promise<T>): Promise<T> => {
    const current = running.get(key) as Promise<T> | undefined;
    if (current) return current;
    const next = run().finally(() => running.delete(key));
    running.set(key, next);
    return next;
  };
}

/** Removed links are only kept for Undo. */
export function purgeRemovedDocuments(db: Db, now = new Date()) {
  const before = new Date(now.getTime() - 7 * DAY).toISOString();
  return db.delete(schema.document).where(lt(schema.document.removedAt, before)).run().changes;
}

export function createDocuments(deps: { db: Db; config: Config; paperless: PaperlessClient }) {
  const { db, config, paperless } = deps;
  const { document, documentUpload, documentDismissal, paperlessConnection, paperlessTripTag } = schema;
  const once = shareRunning();
  // E2E tests put a document in and look for it at once.
  const freshMs = config.E2E ? 0 : FRESH_MS;
  const publicUrl = config.PAPERLESS_PUBLIC_URL ?? config.PAPERLESS_URL ?? null;
  const openUrl = (paperlessId: number) => publicUrl && `${publicUrl}/documents/${paperlessId}/details`;

  /** A document in Paperless that isn't linked here, for PAPERLESS_USER only. Never with its text. */
  const offered = (doc: PaperlessDocument) => ({
    paperlessId: doc.id,
    title: doc.title,
    mime: doc.mime,
    pages: doc.pages,
    date: doc.date,
    openUrl: openUrl(doc.id),
  });

  // Who may do what

  function mayChoose(principal: Principal): boolean {
    if (!config.PAPERLESS_USER) return false;
    const user = db
      .select({ email: schema.user.email })
      .from(schema.user)
      .where(eq(schema.user.id, principal.userId))
      .get();
    return user?.email.toLowerCase() === config.PAPERLESS_USER;
  }
  function mustChoose(ctx: Ctx) {
    if (!mayChoose(ctx.principal))
      throw new DomainError("forbidden", "Only the person whose Paperless this is can do that");
  }

  // The links of a Trip

  type Row = typeof document.$inferSelect;
  const shown = (row: Row, choose: boolean) => ({
    id: row.id,
    ownerType: row.ownerType,
    ownerId: row.ownerId,
    title: row.title,
    mime: row.mime,
    pages: row.pages,
    size: row.size,
    date: row.date,
    openUrl: choose ? openUrl(row.paperlessId) : null,
  });

  /** A link of this Trip that counts, or a 404. */
  const linkOf = (tripId: string, id: string) =>
    must(
      db
        .select()
        .from(document)
        .where(and(eq(document.id, id), eq(document.tripId, tripId), activeLink()))
        .get(),
      "Document",
    );

  const sameOwner = (t: typeof document, o: OwnerRef) =>
    and(eq(t.ownerType, o.ownerType), eq(t.ownerId, o.ownerId));

  function checkOwner(tripId: string, { ownerType, ownerId }: OwnerRef) {
    const there =
      ownerType === "trip"
        ? ownerId === tripId
        : ownersOf(db, tripId, { everywhere: true }).some(
            (o) => o.ownerType === ownerType && o.ownerId === ownerId,
          );
    if (!there) throw notFound(OWNER_WORD[ownerType]);
  }

  /** An Idea that only showed on the Trip is one of its own once it has a document. */
  const ownOwner = (q: Q, ctx: Ctx, tripId: string, { ownerType, ownerId }: OwnerRef): OwnerRef => ({
    ownerType,
    ownerId: ownerType === "idea" ? ownIdea(q, ctx, tripId, ownerId).id : ownerId,
  });

  /** Links a document that was read from Paperless; linking it to the same owner again changes nothing. */
  function addLink(ctx: Ctx, tripId: string, to: OwnerRef, doc: PaperlessDocument, size: number | null) {
    return db.transaction((tx) => {
      const owner = ownOwner(tx, ctx, tripId, to);
      const has = tx
        .select()
        .from(document)
        .where(and(sameOwner(document, owner), eq(document.paperlessId, doc.id), isNull(document.removedAt)))
        .get();
      if (has) return has;
      const row = tx
        .insert(document)
        .values({
          tripId,
          ownerType: owner.ownerType,
          ownerId: owner.ownerId,
          paperlessId: doc.id,
          title: doc.title,
          mime: doc.mime,
          pages: doc.pages,
          date: doc.date,
          size,
          linkedBy: ctx.principal.userId,
        })
        .returning()
        .get();
      record(tx, ctx, "create", row);
      return row;
    });
  }
  /** The history says where, never what: it outlives the link, and titles are personal. */
  const record = (q: Q, ctx: Ctx, action: "create" | "delete", row: Row) =>
    recordSnapshot(q, ctx, row.tripId, "document", action, {
      id: row.id,
      ownerType: row.ownerType,
      ownerId: row.ownerId,
    });

  /** Only for the budget on the phone, so nothing depends on it. */
  const sizeOf = (doc: PaperlessDocument) => paperless.fileSize(doc.id, doc.mime).catch(() => null);

  // The connection and its tags

  const connection = () =>
    db.select().from(paperlessConnection).where(eq(paperlessConnection.id, MAIN)).get();
  /** Asks for the tags. The first time it works, Travelog starts watching for new documents. */
  async function connect() {
    const { tags, version } = await paperless.tags();
    db.insert(paperlessConnection)
      .values({ id: MAIN, since: new Date().toISOString() })
      .onConflictDoNothing()
      .run();
    const named = tags.filter((t) => t.name.toLowerCase() === config.PAPERLESS_TAG.toLowerCase());
    return { tags, version, main: named.find((t) => t.parent === null) ?? named[0] ?? null };
  }
  const noMainTag = `The tag “${config.PAPERLESS_TAG}” isn't in Paperless, or its Travelog user can't see it`;
  const tagsRefused = (refused: boolean) =>
    db
      .update(paperlessConnection)
      .set({ tagsRefused: refused })
      .where(eq(paperlessConnection.id, MAIN))
      .run();

  /** Names for a Trip's tag, the plain one first: two Trips can have the same name. */
  function tagNames(trip: { name: string; startDate: string }): string[] {
    const name = trip.name.trim().slice(0, 100);
    const year = trip.startDate.slice(0, 4);
    return [name, `${name} (${year})`, ...[2, 3, 4, 5].map((n) => `${name} (${year}, ${n})`)];
  }

  /** The tag that stands for a Trip, made on first need; null when Paperless doesn't allow that. */
  const tripTag = (tripId: string, tags: PaperlessTag[], main: PaperlessTag) =>
    once(`tag:${tripId}`, async (): Promise<number | null> => {
      const known = db.select().from(paperlessTripTag).where(eq(paperlessTripTag.tripId, tripId)).get();
      if (known && tags.some((t) => t.id === known.tagId)) return known.tagId;
      const trip = getTrip(db, tripId);
      const used = new Set(
        db
          .select({ tagId: paperlessTripTag.tagId })
          .from(paperlessTripTag)
          .all()
          .map((t) => t.tagId),
      );
      const remember = (tagId: number, made: boolean) => {
        const values = { tagId, made, tripName: trip.name };
        db.insert(paperlessTripTag)
          .values({ tripId, ...values })
          .onConflictDoUpdate({ target: paperlessTripTag.tripId, set: values })
          .run();
        return tagId;
      };
      for (const name of tagNames(trip)) {
        const there = tags.find((t) => t.name.toLowerCase() === name.toLowerCase());
        if (there && there.parent === main.id && !used.has(there.id)) return remember(there.id, false);
        if (there) continue;
        const made = await paperless.createTag(name, main.id);
        if (made === "taken") continue;
        tagsRefused(made === null);
        return made && remember(made.id, true);
      }
      return null;
    });

  /** Trips were renamed: so are the tags Travelog made for them. One that can't be keeps its name. */
  async function renameTags(tags: PaperlessTag[]) {
    const { trip } = schema;
    const rows = db
      .select()
      .from(paperlessTripTag)
      .innerJoin(trip, eq(trip.id, paperlessTripTag.tripId))
      .where(eq(paperlessTripTag.made, true))
      .all();
    for (const { paperless_trip_tag: tag, trip } of rows) {
      if (trip.name === tag.tripName) continue;
      const free = tagNames(trip).find((n) => !tags.some((t) => t.name.toLowerCase() === n.toLowerCase()));
      if (free) await paperless.renameTag(tag.tagId, free);
      db.update(paperlessTripTag)
        .set({ tripName: trip.name })
        .where(eq(paperlessTripTag.tripId, tag.tripId))
        .run();
    }
  }

  // New documents in Paperless, for the Inbox

  let news: { at: number; docs: PaperlessDocument[] } = { at: 0, docs: [] };
  let problem: string | null = null;
  let failures = 0;
  let pausedUntil = 0;
  /** What Paperless read in the documents that wait in the Inbox: only here, only while they do. */
  const texts = new Map<number, { modified: string; text: string }>();

  /** The documents in Paperless that are linked to something, in any Trip. */
  const linkedIds = () =>
    new Set(
      db
        .selectDistinct({ id: document.paperlessId })
        .from(document)
        .where(activeLink())
        .all()
        .map((r) => r.id),
    );

  /** What is new with the travel tag and not linked yet. Paperless failing leaves the last answer. */
  const refreshNews = () =>
    once("news", async () => {
      if (Date.now() < Math.max(news.at + freshMs, pausedUntil)) return;
      try {
        const { tags, main } = await connect();
        if (!main) throw new IntegrationError(noMainTag);
        await renameTags(tags);
        const docs = await paperless.documents({
          tagId: main.id,
          addedAfter: connection()!.since,
          limit: INBOX_LIMIT,
        });
        const linked = linkedIds();
        const waiting = docs.filter((d) => !linked.has(d.id));
        const unread = waiting.filter((d) => texts.get(d.id)?.modified !== d.modified).map((d) => d.id);
        const ids = new Set(waiting.map((d) => d.id));
        for (const id of texts.keys()) if (!ids.has(id)) texts.delete(id);
        for (const d of await paperless.documentsWithText({ ids: unread, limit: INBOX_LIMIT }))
          texts.set(d.id, { modified: d.modified, text: d.text });
        news = { at: Date.now(), docs };
        problem = null;
        failures = 0;
      } catch (err) {
        if (!(err instanceof IntegrationError)) throw err;
        problem = err.message;
        pausedUntil = Date.now() + Math.min(LONGEST_PAUSE_MS, FIRST_PAUSE_MS * 2 ** failures++);
      }
    });

  /**
   * In which of the user's Trips each new document shows, one only: the Trip whose tag it has, else
   * the one where something matches best, else the next that isn't over. One that isn't for a Trip
   * goes on to another only where it has the tag or a match.
   */
  function placeNews(ctx: Ctx, today: string) {
    const trips = listTrips(ctx)
      .toReversed()
      .map((trip) => ({ ...trip, owners: ownersOf(db, trip.id) }));
    const tagOf = new Map(
      db
        .select()
        .from(paperlessTripTag)
        .all()
        .map((t) => [t.tagId, t.tripId]),
    );
    const dismissed = new Set(
      db
        .select()
        .from(documentDismissal)
        .all()
        .map((d) => `${d.tripId} ${d.paperlessId}`),
    );
    const linked = linkedIds();
    const next = trips.find((t) => t.endDate >= today);
    return news.docs
      .filter((doc) => !linked.has(doc.id))
      .flatMap((doc) => {
        const read = { title: doc.title, text: texts.get(doc.id)?.text ?? "" };
        const open = trips.filter((t) => !dismissed.has(`${t.id} ${doc.id}`));
        const tagged = open.filter((t) => doc.tagIds.some((id) => tagOf.get(id) === t.id));
        const fits = (tagged.length ? tagged : open)
          .map((trip) => ({ trip, match: bestMatch(read, trip.owners) }))
          .filter((f) => f.match !== null)
          .sort((a, b) => b.match!.score - a.match!.score);
        const trip = fits[0]?.trip ?? tagged[0] ?? (next && open.includes(next) ? next : undefined);
        return trip ? [{ doc, trip, match: fits[0]?.match ?? null }] : [];
      });
  }

  // Uploads

  const uploadRow = (row: typeof documentUpload.$inferSelect) => ({
    id: row.id,
    ownerType: row.ownerType,
    ownerId: row.ownerId,
    title: row.title,
    mime: row.mime,
    problem: row.problem,
  });

  const uploadsOf = (tripId: string) =>
    db
      .select()
      .from(documentUpload)
      .where(and(eq(documentUpload.tripId, tripId), ownerIsThere(documentUpload)))
      .orderBy(asc(documentUpload.createdAt))
      .all();

  /** Looks at one upload that Paperless was still reading, and links what became of it. */
  async function settle(row: typeof documentUpload.$inferSelect) {
    const { ownerType, ownerId, tripId, uploadedBy } = row;
    const failed = (why: string) =>
      db.update(documentUpload).set({ problem: why }).where(eq(documentUpload.id, row.id)).run();
    const task = await paperless.task(row.taskId);
    if (task.state === "reading") return;
    if (task.state === "unknown") {
      if (Date.now() - Date.parse(row.createdAt) > UPLOAD_FORGOTTEN_MS)
        failed("Paperless doesn't know about this upload any more. Look for the file there.");
      return;
    }
    if (task.state === "failed") {
      failed("Paperless couldn't read this file.");
      return;
    }
    const member = db
      .select({ name: schema.user.name })
      .from(schema.user)
      .where(eq(schema.user.id, uploadedBy))
      .get();
    const principal: Principal = {
      kind: "user",
      userId: uploadedBy,
      name: member?.name ?? uploadedBy,
      canWrite: true,
      canDelete: true,
    };
    const doc = await paperless.document(task.documentId);
    if (task.state === "duplicate") {
      // The same file is there already. Whose it is isn't for everyone to know.
      const main = doc && !mayChoose(principal) ? (await connect()).main : null;
      const allowed = doc && (mayChoose(principal) || (main && doc.tagIds.includes(main.id)));
      if (!allowed) {
        failed(
          task.inTrash
            ? "Paperless has this file in its trash. Take it out there first."
            : "Paperless has this file already, but Travelog may not link it.",
        );
        return;
      }
    }
    if (!doc) {
      failed("Paperless has the file now, but its Travelog user may not see it.");
      return;
    }
    const size = await sizeOf(doc);
    // Someone took the upload away meanwhile: then it isn't linked either.
    if (!db.delete(documentUpload).where(eq(documentUpload.id, row.id)).returning().get()) return;
    addLink({ db, principal }, tripId, { ownerType, ownerId }, doc, size);
  }

  const settleUploads = (tripId: string) =>
    once(`uploads:${tripId}`, async () => {
      const reading = uploadsOf(tripId).filter((u) => u.problem === null);
      await Promise.all(
        reading.map((row) =>
          settle(row).catch((err) => {
            if (!(err instanceof IntegrationError)) throw err;
            // Paperless is away for the moment, and the next look tries again; a missing right stays.
            if (err.upstreamStatus === 403)
              db.update(documentUpload)
                .set({ problem: `Paperless has the file, but Travelog can't follow it. ${err.message}.` })
                .where(eq(documentUpload.id, row.id))
                .run();
          }),
        ),
      );
    });

  return {
    /** What the app needs to know before it shows anything. */
    access: (principal: Principal) => ({
      mayChoose: mayChoose(principal),
      maxBytes: config.PAPERLESS_MAX_MB * 1024 * 1024,
    }),

    /** The Trip's Documents, from our own database only: Paperless may be away. */
    list(ctx: Ctx, tripId: string) {
      const choose = mayChoose(ctx.principal);
      const rows = db
        .select()
        .from(document)
        .where(and(eq(document.tripId, tripId), activeLink()))
        .orderBy(asc(document.createdAt))
        .all();
      return { documents: rows.map((row) => shown(row, choose)), uploads: uploadsOf(tripId).map(uploadRow) };
    },

    async link(ctx: Ctx, tripId: string, { paperlessId, ...owner }: OwnerRef & { paperlessId: number }) {
      mustChoose(ctx);
      checkOwner(tripId, owner);
      const doc = must(await paperless.document(paperlessId), "Document in Paperless");
      return shown(addLink(ctx, tripId, owner, doc, await sizeOf(doc)), true);
    },

    /** Takes the link away; the document in Paperless stays as it is. */
    remove(ctx: Ctx, tripId: string, id: string) {
      const row = linkOf(tripId, id);
      db.transaction((tx) => {
        tx.update(document)
          .set({ removedAt: new Date().toISOString(), removedBy: ctx.principal.userId })
          .where(eq(document.id, id))
          .run();
        record(tx, ctx, "delete", row);
      });
    },

    /** Undo of `remove`, soon after and by whoever removed it (or whose Paperless it is). */
    restore(ctx: Ctx, tripId: string, id: string) {
      const since = new Date(Date.now() - UNDO_MS).toISOString();
      const row = db
        .select()
        .from(document)
        .where(and(eq(document.id, id), eq(document.tripId, tripId), gt(document.removedAt, since)))
        .get();
      if (!row || (row.removedBy !== ctx.principal.userId && !mayChoose(ctx.principal)))
        throw notFound("Document");
      const again = db
        .select()
        .from(document)
        .where(
          and(
            sameOwner(document, row),
            eq(document.paperlessId, row.paperlessId),
            isNull(document.removedAt),
          ),
        )
        .get();
      if (again) return;
      db.transaction((tx) => {
        tx.update(document).set({ removedAt: null, removedBy: null }).where(eq(document.id, id)).run();
        record(tx, ctx, "create", row);
      });
    },

    /** The file of a linked document, streamed from Paperless. */
    async file(tripId: string, id: string) {
      const row = linkOf(tripId, id);
      const file = await paperless.file(row.paperlessId, row.mime);
      if (!file) throw new DomainError("notFound", "Paperless doesn't have this document any more");
      return { ...file, title: row.title };
    },

    /** What Paperless read in a linked document. */
    async text(tripId: string, id: string) {
      const row = linkOf(tripId, id);
      const doc = await paperless.document(row.paperlessId);
      if (!doc) throw new DomainError("notFound", "Paperless doesn't have this document any more");
      return doc.text;
    },

    /** Everything in Paperless with these words that its Travelog user can see. */
    async search(ctx: Ctx, tripId: string, owner: OwnerRef, text: string) {
      mustChoose(ctx);
      checkOwner(tripId, owner);
      const docs = await paperless.documents({ text, limit: 20 });
      const here = linkedTo(owner);
      return docs.map((doc) => ({
        ...offered(doc),
        linked: here.has(doc.id),
        reason: null as DocumentReason | null,
      }));
    },

    /** "May belong here": what matches one owner, the best first. */
    async suggest(ctx: Ctx, tripId: string, owner: OwnerRef) {
      mustChoose(ctx);
      checkOwner(tripId, owner);
      const it = ownersOf(db, tripId, { everywhere: true }).find(
        (o) => o.ownerType === owner.ownerType && o.ownerId === owner.ownerId,
      );
      if (!it) return [];
      await refreshNews();
      const words = [
        ...it.bookingRefs.filter((r) => usableRef(r)),
        ...it.names.filter((n) => n && n.length >= 6),
      ];
      const found = await Promise.all(
        [...new Set(words as string[])]
          .slice(0, 4)
          .map((text) => paperless.documentsWithText({ text, limit: 10 })),
      );
      const recent = news.docs.map((d): TextDocument => ({ ...d, text: texts.get(d.id)?.text ?? "" }));
      const docs = new Map([...recent, ...found.flat()].map((d) => [d.id, d]));
      const here = linkedTo(owner);
      return [...docs.values()]
        .filter((doc) => !here.has(doc.id))
        .map((doc) => ({ doc, match: matchDocument(doc, it) }))
        .filter((m) => m.match !== null)
        .sort((a, b) => b.match!.score - a.match!.score)
        .slice(0, 5)
        .map(({ doc, match }) => ({
          ...offered(doc),
          linked: false,
          reason: match!.reason as DocumentReason | null,
        }));
    },

    /** Hands a file to Paperless. It shows as being read until `checkUploads` finds it done. */
    async upload(ctx: Ctx, tripId: string, owner: OwnerRef, file: File, title: string) {
      checkOwner(tripId, owner);
      const { tags, main } = await connect();
      if (!main) throw new DomainError("conflict", noMainTag);
      const own = await tripTag(tripId, tags, main);
      const taskId = await paperless.upload(file, title, own === null ? [main.id] : [main.id, own]);
      const row = db
        .insert(documentUpload)
        .values({
          tripId,
          ...ownOwner(db, ctx, tripId, owner),
          title,
          mime: file.type || "application/octet-stream",
          taskId,
          uploadedBy: ctx.principal.userId,
        })
        .returning()
        .get();
      return uploadRow(row);
    },

    /** The uploads that aren't Documents yet, after looking how far Paperless is. */
    async checkUploads(tripId: string) {
      await settleUploads(tripId);
      return uploadsOf(tripId).map(uploadRow);
    },

    /** Takes a failed upload off the list, or gives up waiting; Paperless keeps what it has. */
    forgetUpload(tripId: string, id: string) {
      const gone = db
        .delete(documentUpload)
        .where(and(eq(documentUpload.id, id), eq(documentUpload.tripId, tripId)))
        .returning()
        .get();
      must(gone, "Upload");
    },

    /** New documents that show in this Trip, each with what it probably belongs to. */
    async inbox(ctx: Ctx, tripId: string, now = new Date()) {
      mustChoose(ctx);
      await settleUploads(tripId);
      await refreshNews();
      const items = placeNews(ctx, now.toISOString().slice(0, 10))
        .filter((p) => p.trip.id === tripId)
        .map(({ doc, trip, match }) => {
          const owner = match && trip.owners.find((o) => o.ownerId === match.ownerId)!;
          return {
            ...offered(doc),
            match: match &&
              owner && {
                ownerType: match.ownerType,
                ownerId: match.ownerId,
                name: owner.name,
                where: owner.where,
                reason: match.reason,
              },
          };
        });
      return { items, problem };
    },

    dismiss(ctx: Ctx, tripId: string, paperlessId: number) {
      mustChoose(ctx);
      db.insert(documentDismissal).values({ tripId, paperlessId }).onConflictDoNothing().run();
    },
    undismiss(ctx: Ctx, tripId: string, paperlessId: number) {
      mustChoose(ctx);
      db.delete(documentDismissal)
        .where(and(eq(documentDismissal.tripId, tripId), eq(documentDismissal.paperlessId, paperlessId)))
        .run();
    },

    /** What a document can be linked to, for picking by hand. */
    owners(ctx: Ctx, tripId: string) {
      mustChoose(ctx);
      return ownersOf(db, tripId).map(({ ownerType, ownerId, name, where, date }) => ({
        ownerType,
        ownerId,
        name,
        where,
        date,
      }));
    },

    /** How the connection is, for Settings. */
    async status(ctx: Ctx) {
      mustChoose(ctx);
      const none = { version: null, since: null, tripTags: true };
      try {
        const { version, main } = await connect();
        const { since, tagsRefused } = connection()!;
        return {
          version,
          since,
          tripTags: !tagsRefused,
          problem: main ? null : noMainTag,
          tag: config.PAPERLESS_TAG,
        };
      } catch (err) {
        if (!(err instanceof IntegrationError)) throw err;
        return { ...none, problem: err.message, tag: config.PAPERLESS_TAG };
      }
    },
  };

  function linkedTo(owner: OwnerRef) {
    const rows = db
      .select({ id: document.paperlessId })
      .from(document)
      .where(and(sameOwner(document, owner), isNull(document.removedAt)))
      .all();
    return new Set(rows.map((r) => r.id));
  }
}

const OWNER_WORD: Record<DocumentOwner, string> = {
  stay: "Stay",
  legOption: "Leg Option",
  idea: "Idea",
  trip: "Trip",
};

export type Documents = ReturnType<typeof createDocuments>;
