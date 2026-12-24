import { describe, expect, test } from "bun:test";
import examples from "../../../../apps/server/test/android-api/hours-now.json" with { type: "json" };
import {
  hoursProblem,
  hoursText,
  isClosedOn,
  nowText,
  type PlaceHours,
  weekText,
} from "../../src/rules/hours.ts";
import { timeToMinutes } from "../../src/rules/dates.ts";

const { usual, bar, always, midnight, raw } = examples.hours as unknown as Record<string, PlaceHours>;

describe("opening hours in words", () => {
  // The Android app says it itself, so that it is right offline and as the day goes on: same examples.
  test("today as it matters now, and any other day", () => {
    for (const { hours, date, time, now, day } of examples.cases) {
      const place = hours ? (examples.hours as unknown as Record<string, PlaceHours>)[hours] : null;
      expect({ hours, date, time, now: nowText(place, date, timeToMinutes(time)) }).toEqual({
        hours,
        date,
        time,
        now,
      });
      expect({ hours, date, day: hoursText(place, date) }).toEqual({ hours, date, day });
    }
  });

  test("the week by runs of days", () => {
    expect(weekText(bar!.week!)).toEqual([
      "Mon–Thu closed",
      "Fri 18:00–03:00",
      "Sat 18:00–02:00",
      "Sun unknown",
    ]);
    expect(weekText(always!.week!)).toEqual(["Every day open 24 hours"]);
  });

  test("only a certain closed day is closed", () => {
    expect(isClosedOn(usual, "2027-04-05")).toBe(true);
    // A public holiday the hours don't mention, a day with unknown hours, hours nobody understands, none.
    expect([
      isClosedOn(usual, "2027-05-03"),
      isClosedOn(bar, "2027-04-11"),
      isClosedOn(raw, "2027-04-05"),
      isClosedOn(null, "2027-04-05"),
    ]).toEqual([false, false, false, false]);
  });
});

describe("hoursProblem", () => {
  const at = (
    hours: PlaceHours | undefined,
    date: string,
    anchor: string | null,
    durationMin: number | null = null,
  ) => hoursProblem(hours, date, { anchorMinutes: anchor && timeToMinutes(anchor), durationMin } as never);

  test("without a time only a closed day is a problem", () => {
    expect(at(usual, "2027-04-05", null)).toBe("Closed on Mondays");
    expect(at(usual, "2027-04-07", null)).toBe("Closed on Wed 7 April");
    expect(at(usual, "2027-04-06", null, 1200)).toBeNull();
  });

  test("no general words when it is open on another such day of the Trip", () => {
    const closed = Array.from({ length: 7 }, () => []);
    const season = (date: string): PlaceHours => ({
      week: closed,
      days: [{ date, open: [[540, 1020]], holiday: false }],
      text: [],
      checked: "2027-04-01",
    });
    expect(at({ ...season("2027-04-12"), days: [] }, "2027-04-05", null)).toBe("Closed every day");
    expect(at(season("2027-04-12"), "2027-04-05", null)).toBe("Closed on Mon 5 April");
    expect(at(season("2027-04-13"), "2027-04-05", null)).toBe("Closed on Mondays");
  });

  test("with a time also being there while it is closed", () => {
    expect(at(usual, "2027-04-05", "10:00")).toBe("Closed on Mondays");
    expect(at(usual, "2027-04-06", "08:00")).toBe("Closed at 08:00, open 09:00–17:00");
    expect(at(usual, "2027-04-06", "17:00")).toBe("Closed at 17:00, open 09:00–17:00");
    expect(at(usual, "2027-04-10", "12:30")).toBe("Closed at 12:30, open 09:00–12:00, 13:00–17:00");
    expect(at(usual, "2027-04-06", "09:00")).toBeNull();
  });

  test("a duration only counts when the Visit has one of its own", () => {
    expect(at(usual, "2027-04-06", "16:30")).toBeNull();
    expect(at(usual, "2027-04-06", "16:30", 30)).toBeNull();
    expect(at(usual, "2027-04-06", "16:30", 60)).toBe("Closes at 17:00, but the Visit goes on until 17:30");
  });

  test("past midnight", () => {
    // Saturday 01:30 still belongs to Friday evening; Sunday's hours aren't known, Saturday's go until 02:00.
    expect(at(bar, "2027-04-10", "01:30")).toBeNull();
    expect(at(bar, "2027-04-10", "04:00")).toBe("Closed at 04:00, open 18:00–02:00");
    expect(at(bar, "2027-04-09", "23:00", 180)).toBeNull();
    expect(at(bar, "2027-04-09", "23:00", 300)).toBe("Closes at 03:00, but the Visit goes on until 04:00");
    expect(at(midnight, "2027-04-06", "23:00", 90)).toBe(
      "Closes at 24:00, but the Visit goes on until 00:30",
    );
    expect(at(always, "2027-04-06", "23:00", 90)).toBeNull();
  });

  test("never when it isn't certain", () => {
    expect(at(usual, "2027-05-03", null)).toBeNull();
    expect(at(usual, "2027-04-29", "20:00")).toBeNull();
    expect(at(bar, "2027-04-11", "12:00")).toBeNull();
    expect(at(raw, "2027-04-06", "12:00")).toBeNull();
    expect(at(undefined, "2027-04-06", "12:00")).toBeNull();
  });
});
