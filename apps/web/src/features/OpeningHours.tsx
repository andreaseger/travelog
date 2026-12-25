import { hoursText, nowText, type PlaceHours } from "@travelog/domain/rules";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { placeSourceName, usePlaceDetails } from "../data/places.ts";
import { shortDate } from "./day/plan.ts";
import type { LocalNow } from "./tripClock.ts";
import styles from "./OpeningHours.module.css";

type WithHours = { placeRef: string | null; hours: PlaceHours | null };

/** How a place opens on the day shown: as it is now when that is today, else that day's hours. */
export const openText = (hours: PlaceHours | null, date: string, now: LocalNow) =>
  date === now.date ? nowText(hours, date, now.minutes) : hoursText(hours, date);

/** The same for a row that has more to say: nothing when it isn't known. Without `now` it is the day's hours. */
export const knownHours = (hours: PlaceHours | null, date: string, now?: LocalNow) => {
  const text = now ? openText(hours, date, now) : hoursText(hours, date);
  return text === "Hours unknown" ? null : text;
};

/** Refs whose hours were asked for again, so that a place without any isn't asked for on every render. */
const renewed = new Set<string>();

/**
 * Ideas come with the hours our server knows. Opening one whose place it hasn't looked up yet makes it do
 * so, and the Ideas and Day Plans are loaded once more to have them.
 */
export function useLoadHours(tripId: string, idea: WithHours | null | undefined) {
  const client = useQueryClient();
  const ref = idea?.placeRef ?? null;
  const details = usePlaceDetails(ref).data;
  const missing = !!ref && !idea?.hours && !!details?.openingHours?.weekdayDescriptions.length;
  useEffect(() => {
    const key = `${tripId}|${ref}`;
    if (!missing || renewed.has(key)) return;
    renewed.add(key);
    void client.invalidateQueries({ queryKey: ["trip", tripId, "ideas"] });
    void client.invalidateQueries({ queryKey: ["trip", tripId, "day"] });
  }, [client, tripId, ref, missing]);
}

/** The opening hours of a place in full: the day shown, the usual week, and where they are from. */
export function OpeningHours({
  idea,
  date,
  now,
}: {
  idea: WithHours;
  /** The day it is about; without one only the usual week. */
  date: string | null;
  now: LocalNow;
}) {
  const { hours, placeRef } = idea;
  if (!hours) return "Not known";
  const day = date && hours.week ? openText(hours, date, now) : null;
  return (
    <>
      {day && <p className={styles.day}>{day}</p>}
      <ul className={styles.lines} aria-label="Usual opening hours">
        {hours.text.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p className={styles.source}>
        From {placeSourceName(placeRef ?? "")}, checked {shortDate(hours.checked)}. Hours can be out of date.
      </p>
    </>
  );
}
