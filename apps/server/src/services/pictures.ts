import { schema } from "@travelog/domain/db";
import { type Picture, type ShownPicture, shownPicture } from "@travelog/domain/rules";
import { and, asc, eq, isNotNull, ne } from "drizzle-orm";
import type { z } from "zod";
import { type FoundPicture, IntegrationError, type PictureProvider } from "../integrations/types.ts";
import { type Ctx, insertRow, notFound, patchRow, type Q } from "./core.ts";
import { checkDate } from "./days.ts";
import { ownIdea, patchIdea } from "./idea-rows.ts";
import type { PictureOf } from "./inputs.ts";
import { getDestination } from "./route.ts";
import { tripRow } from "./trips.ts";

// Pictures from Unsplash (ADR 0011). Only a person picks one, so agents have no tool for it. The apps
// send the id of a photo and never its address: what is stored comes from Unsplash.

const DAY = 86_400_000;
const MAX_SEARCHES = 300;

/** The Unsplash quota is small (50 requests an hour): a search is asked once a day, and its photos are known. */
export function rememberedPictures(provider: PictureProvider): PictureProvider {
  const searches = new Map<string, { at: number; found: Promise<FoundPicture[]> }>();
  const kept = async (id: string) => {
    for (const { found } of searches.values()) {
      const photo = (await found.catch(() => [])).find((p) => p.id === id);
      if (photo) return photo;
    }
    return null;
  };
  return {
    ...provider,
    search(text) {
      const key = text.trim().replace(/\s+/g, " ").toLowerCase();
      const known = searches.get(key);
      if (known && Date.now() - known.at < DAY) return known.found;
      const found = provider.search(text);
      searches.delete(key);
      searches.set(key, { at: Date.now(), found });
      found.catch(() => searches.get(key)?.found === found && searches.delete(key));
      if (searches.size > MAX_SEARCHES) searches.delete(searches.keys().next().value!);
      return found;
    },
    photo: async (id) => (await kept(id)) ?? provider.photo(id),
  };
}

export function requirePictures(provider: PictureProvider | null): PictureProvider {
  if (!provider) throw new IntegrationError("Pictures are off: set UNSPLASH_ACCESS_KEY", 503);
  return provider;
}

/** The photo with this id, ready to be stored; null for none. */
export async function pickedPicture(
  provider: PictureProvider | null,
  photoId: string | null,
): Promise<Picture | null> {
  if (photoId === null) return null;
  const pictures = requirePictures(provider);
  const found = await pictures.photo(photoId);
  if (!found) throw notFound("Picture");
  // Unsplash wants to know; that it couldn't be told is no reason to refuse the picture.
  void pictures
    .picked(found)
    .catch((err) => console.error(`Telling Unsplash about a picture: ${(err as Error).message}`));
  const { reportTo: _r, ...picture } = found;
  return picture;
}

/** Sets or takes away the picture of something on a Trip. An Idea's is shared by all Trips. */
export function setPicture(
  ctx: Ctx,
  tripId: string,
  what: z.infer<typeof PictureOf>,
  picture: Picture | null,
) {
  ctx.db.transaction((tx) => {
    switch (what.of) {
      case "trip":
        patchRow(tx, ctx, tripId, "trip", schema.trip, tripRow(tx, tripId), { picture });
        return;
      case "destination":
        patchRow(tx, ctx, tripId, "destination", schema.destination, getDestination(tx, tripId, what.id), {
          picture,
        });
        return;
      case "idea":
        patchIdea(tx, ctx, tripId, ownIdea(tx, ctx, tripId, what.id), { picture });
        return;
      case "day": {
        const { date } = what;
        checkDate(tx, tripId, date);
        const { dayPlan } = schema;
        const day = tx
          .select()
          .from(dayPlan)
          .where(and(eq(dayPlan.tripId, tripId), eq(dayPlan.date, date)))
          .get();
        if (day) patchRow(tx, ctx, tripId, "dayPlan", dayPlan, day, { picture });
        else if (picture) insertRow(tx, ctx, tripId, "dayPlan", dayPlan, { tripId, date, picture });
      }
    }
  });
}

/** What a Trip can borrow, in the order of its Stops. */
export function stopPictures(
  stops: readonly { destinationId: string }[],
  destinations: readonly { id: string; name: string; picture: Picture | null }[],
) {
  const byId = new Map(destinations.map((d) => [d.id, d]));
  return stops.flatMap((s) => byId.get(s.destinationId) ?? []);
}

/** The picture of each day that has one: its own, or that of its first Visit with one that isn't skipped. */
export function dayPictures(q: Q, tripId: string): Map<string, ShownPicture> {
  const { dayPlan, planEntry, idea } = schema;
  const own = new Map(
    q
      .select({ date: dayPlan.date, picture: dayPlan.picture })
      .from(dayPlan)
      .where(and(eq(dayPlan.tripId, tripId), isNotNull(dayPlan.picture)))
      .all()
      .map((d) => [d.date, d.picture]),
  );
  const visits = Map.groupBy(
    q
      .select({ date: planEntry.date, name: idea.name, picture: idea.picture })
      .from(planEntry)
      .innerJoin(idea, eq(idea.id, planEntry.ideaId))
      .where(and(eq(planEntry.tripId, tripId), ne(planEntry.status, "skipped"), isNotNull(idea.picture)))
      .orderBy(asc(planEntry.date), asc(planEntry.position))
      .all(),
    (visit) => visit.date,
  );
  const dates = new Set([...own.keys(), ...visits.keys()]);
  return new Map(
    [...dates].flatMap((date) => {
      const shown = shownPicture(own.get(date), visits.get(date) ?? []);
      return shown ? [[date, shown] as const] : [];
    }),
  );
}
