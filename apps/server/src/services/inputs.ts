import {
  BOOKING_STATUS,
  DOCUMENT_OWNER,
  ENTRY_STATUS,
  HOP_MODE,
  IDEA_CATEGORY,
  LEG_BOOKING_STATUS,
  PRIORITY,
  SEGMENT_MODE,
} from "@travelog/domain/schema";
import { MAX_REACH_KM } from "@travelog/domain/rules";
import { z } from "zod";

// Input schemas shared by the REST routes and the MCP tools. Create schemas take an optional
// client-made id; patch schemas are partial, and only the fields sent are changed.

export const DateString = z.iso.date().describe("Local calendar date YYYY-MM-DD");
export const TimeString = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM")
  .describe("Local 24-hour time HH:MM");
/** Long enough for an Idea that only shows on a Trip: its spot's id and the Trip's (idea-rows.ts). */
const Id = z.string().min(1).max(210);
const Text = z.string().max(20_000);
const Name = z.string().trim().min(1).max(200);
const Currency = z
  .string()
  .regex(/^[A-Z]{3}$/, "Expected an ISO 4217 code")
  .describe("ISO 4217 code, e.g. EUR");
const Money = z
  .number()
  .int()
  .describe(
    "Integer amount in the currency's minor units: cents for EUR, whole yen for JPY (8950 is 89.50 EUR; 1500 is 1500 JPY)",
  );
const Lat = z.number().min(-90).max(90);
const Lng = z.number().min(-180).max(180);
const TimeZone = z
  .string()
  .describe("IANA time zone, e.g. Asia/Seoul")
  .refine((tz) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Unknown IANA time zone");

const Reach = z
  .number()
  .int()
  .min(0)
  .max(MAX_REACH_KM)
  .describe("How far from a Stop, in km in a straight line, Ideas count as near; 0 is the city only");
const NewPrices = Currency.describe("Currency new prices get, ISO 4217");
const INHERITED = "null inherits it again";

const TravelMode = z
  .enum(HOP_MODE)
  .describe(
    "How you get around: walk, transit, taxi or car, for Hops without a mode of their own. Hops up to 1.5 km are walked anyway; with walk those up to 3 km too, and longer ones go by transit; with taxi those over 50 km go by transit; car has no limit",
  );

/** The settings that inherit (all Trips → Trip → Stop): null takes the value of the level above. */
const OwnSettings = {
  homeName: Name.nullable().describe(`Where Trips start and end; ${INHERITED}`).optional(),
  homeTimeZone: TimeZone.nullable().optional(),
  dayStart: TimeString.nullable().describe(`When days start, HH:MM; ${INHERITED}`).optional(),
  currency: NewPrices.nullable().describe(`Currency new prices get, ISO 4217; ${INHERITED}`).optional(),
  totalsCurrency: Currency.nullable()
    .describe(`Currency sums are converted to, ISO 4217; ${INHERITED}`)
    .optional(),
  localNames: z
    .array(z.string().regex(/^[A-Za-z]{2,3}([-_][A-Za-z0-9]{2,8})*$/, "Expected a language tag like ja"))
    .max(50)
    .nullable()
    .describe(
      `Languages (BCP 47: ja, ko, zh-Hans, zh-Hant, th, …) whose local names are shown next to a place's name; [] shows none, ${INHERITED}`,
    )
    .optional(),
  reachKm: Reach.nullable().optional(),
  travelMode: TravelMode.nullable().describe(`${TravelMode.description}; ${INHERITED}`).optional(),
};
export const DefaultsPatch = z.object(OwnSettings);
export const TripSettings = z.object(OwnSettings);
export const SuggestionAnswer = z.object({ countryCode: z.string().length(2), accept: z.boolean() });

const TripFields = z.object({
  name: Name,
  startDate: DateString.describe("The day you leave Home, YYYY-MM-DD"),
  endDate: DateString.describe("The day you are back Home, YYYY-MM-DD"),
  ...OwnSettings,
  notes: Text.describe("Markdown; replaces the whole text").optional(),
});
export const TripCreate = TripFields.extend({ id: Id.optional() });
export const TripPatch = TripFields.partial().extend({
  /** With a new start: move every Stop, Stay, Segment and Day Plan along (booked ones excepted). */
  moveEverything: z
    .boolean()
    .describe(
      "With a new startDate: move every Stop, Stay, Segment and Day Plan by as many days (booked ones stay)",
    )
    .optional(),
});

const HideLocalName = z
  .boolean()
  .describe("true never shows the local name, even with its language switched on; it is kept")
  .optional();

const DestinationFields = z.object({
  name: Name,
  localName: z.string().max(200).nullable().describe("Name in the local script, e.g. 北京").optional(),
  localNameHidden: HideLocalName,
  lang: z.string().max(35).nullable().describe("BCP 47 tag of localName, e.g. zh-Hans").optional(),
  countryCode: z.string().length(2).nullable().describe("ISO 3166-1 alpha-2, e.g. CN").optional(),
  /** Set when picked from Google's city suggestions: its coordinates are then refreshed. */
  placeRef: z
    .string()
    .max(300)
    .nullable()
    .describe('The place source\'s ref, e.g. "osm:R123" or "google:ChIJ…"')
    .optional(),
  lat: Lat.nullable().optional(),
  lng: Lng.nullable().optional(),
  /** Looked up from lat/lng when left out. */
  timeZone: TimeZone.optional(),
  reachKm: Reach.nullable()
    .describe(
      "How far from here, in km in a straight line, Ideas count as near; 0 is the city only, null what the Trip says",
    )
    .optional(),
  currency: NewPrices.nullable()
    .describe("Currency new prices here get, ISO 4217; null what the Trip says")
    .optional(),
  travelMode: TravelMode.nullable()
    .describe(`${TravelMode.description}. It counts for Hops that start here; null what the Trip says`)
    .optional(),
  notes: Text.optional(),
});
export const DestinationCreate = DestinationFields.extend({ id: Id.optional() });
export const DestinationPatch = DestinationFields.partial();

export const StopCreate = z.object({
  id: Id.optional(),
  destinationId: Id.describe("The Destination the Stop is at"),
  arriveDate: DateString,
  departDate: DateString,
  position: z.number().int().min(0).describe("0-based place in the route; the end when left out").optional(),
});
export const StopPatch = StopCreate.omit({ id: true, position: true }).partial();
export const StopOrder = z.object({
  ids: z.array(Id).describe("Every Stop id of the Trip, in the new order"),
});
export const StopResize = z.object({
  nights: z.number().int().min(1).describe("The Stop's new number of nights"),
  mode: z
    .enum(["shift", "shorten"])
    .describe(
      "shift: the later Stops move by as many days; shorten: only the next Stop gives or takes the nights (the last Stop always shifts)",
    ),
});

/** The dates bookings ask for: only the ends sent move (see `setStopDates`). */
export const StopDates = z.object({
  stops: z
    .array(z.object({ id: Id, arriveDate: DateString.optional(), departDate: DateString.optional() }))
    .min(1)
    .max(100),
});

const StayFields = z.object({
  name: Name,
  address: z.string().max(500).nullable().optional(),
  placeRef: z.string().max(300).nullable().optional(),
  lat: Lat.nullable().optional(),
  lng: Lng.nullable().optional(),
  checkInDate: DateString,
  checkOutDate: DateString,
  checkInTime: TimeString.nullable().optional(),
  checkOutTime: TimeString.nullable().optional(),
  bookingStatus: z.enum(BOOKING_STATUS).optional(),
  price: Money.nullable().optional(),
  currency: Currency.nullable().optional(),
  bookingRef: z.string().max(200).nullable().optional(),
  notes: Text.optional(),
});
export const StayCreate = StayFields.extend({ id: Id.optional() });
export const StayPatch = StayFields.partial();

export const LegCreate = z.object({
  id: Id.optional(),
  /** null is Home. */
  fromStopId: Id.nullable(),
  toStopId: Id.nullable(),
  notes: Text.optional(),
});
export const LegPatch = LegCreate.omit({ id: true }).partial();

const Mode = z.enum(SEGMENT_MODE);
const SegmentFields = z.object({
  mode: Mode,
  carrier: z.string().max(200).nullable().optional(),
  number: z.string().max(50).nullable().optional(),
  fromName: Name,
  fromCode: z.string().max(20).nullable().optional(),
  fromLat: Lat.nullable().optional(),
  fromLng: Lng.nullable().optional(),
  toName: Name,
  toCode: z.string().max(20).nullable().optional(),
  toLat: Lat.nullable().optional(),
  toLng: Lng.nullable().optional(),
  departDate: DateString,
  departTime: TimeString,
  /** Looked up from fromLat/fromLng when left out. */
  departTz: TimeZone.optional(),
  arriveDate: DateString,
  arriveTime: TimeString,
  /** Looked up from toLat/toLng when left out. */
  arriveTz: TimeZone.optional(),
  seat: z.string().max(50).nullable().optional(),
  coach: z.string().max(50).nullable().optional(),
  platform: z.string().max(50).nullable().optional(),
  bookingRef: z.string().max(200).nullable().optional(),
  stopoverDestinationId: Id.nullable().optional(),
  notes: Text.optional(),
});
export const SegmentCreate = SegmentFields.extend({
  id: Id.optional(),
  /** The Leg Option's mode when left out. */
  mode: Mode.optional(),
  position: z.number().int().min(0).optional(),
});
export const SegmentPatch = SegmentFields.partial();

const LegOptionFields = z.object({
  title: Name,
  /** How you mean to travel, even before anything is booked; null clears it. */
  mode: Mode.nullable().optional(),
  bookingStatus: z
    .enum(LEG_BOOKING_STATUS)
    .describe("noBooking: travelled flexibly, the ticket is bought on the spot")
    .optional(),
  price: Money.nullable().optional(),
  currency: Currency.nullable().optional(),
  notes: Text.optional(),
});
/** Rides of a Leg in a row: from one of its Stopovers (its `key`) to another; null is the Leg's own Stop. */
const RideSpan = z
  .object({ from: z.string().min(1).max(300).nullable(), to: z.string().min(1).max(300).nullable() })
  .describe(
    "The ride it is for, on a Leg with Stopovers: the keys of the Stopovers it starts and ends at (stopovers[].key of the Leg), null for the Leg's own Stop. Both null, or left out, is the whole Leg.",
  );
export const LegOptionCreate = LegOptionFields.extend({
  id: Id.optional(),
  ride: RideSpan.optional(),
  /** The mode's name ("Train") when left out. */
  title: Name.optional(),
  /** Select this option right away. */
  select: z.boolean().optional(),
  /** Its Segments in order, so an agent can write a whole option in one call. */
  segments: z.array(SegmentCreate.omit({ position: true })).optional(),
});
export const LegOptionPatch = LegOptionFields.extend({
  /** null goes back to the mode's name, which then follows the mode. */
  title: Name.nullable(),
  ride: RideSpan,
}).partial();
/** A Stopover set on a Leg. */
export const StopoverCreate = z.object({
  id: Id.optional(),
  name: Name,
  lat: Lat,
  lng: Lng,
});
/** Which Stopover of a Leg goes, by its key; all of them when left out. */
export const StopoverRemove = z.object({ stopover: z.string().min(1).max(300).optional() });
/**
 * The booking of a Leg Option that is one ride: its times, reference and seat. The Leg's Stops
 * give the places and time zones, and the Leg Option its mode.
 */
export const LegOptionBooking = z.object({
  departDate: DateString,
  departTime: TimeString,
  arriveDate: DateString,
  arriveTime: TimeString,
  bookingRef: z.string().trim().max(200).nullable().optional(),
  seat: z.string().trim().max(50).nullable().optional(),
  carrier: z.string().trim().max(200).nullable().optional(),
  number: z.string().trim().max(50).nullable().optional(),
  /** true marks the Leg Option booked; false takes a booked one back to planned. */
  booked: z.boolean().optional(),
});

const IdeaFields = z.object({
  name: Name,
  localName: z.string().max(200).nullable().describe("Name in the local script, e.g. 故宫").optional(),
  localNameHidden: HideLocalName,
  category: z.enum(IDEA_CATEGORY).optional(),
  priority: z.enum(PRIORITY).optional(),
  durationMin: z
    .number()
    .int()
    .min(0)
    .max(24 * 60)
    .describe("Expected time spent, in minutes")
    .optional(),
  placeRef: z
    .string()
    .max(300)
    .nullable()
    .describe('The place source\'s ref, e.g. "osm:N123" or "google:ChIJ…"')
    .optional(),
  lat: Lat.nullable().describe("WGS-84").optional(),
  lng: Lng.nullable().describe("WGS-84").optional(),
  address: z.string().max(500).nullable().optional(),
  notes: Text.optional(),
  links: z.array(z.url()).max(50).optional(),
});
/** The pin: only for an Idea without a location, or one to count as in a city it isn't in. */
const KeptWith = Id.nullable()
  .describe(
    "Destination id to keep it with. Leave it out when it has a location: it then shows at every Stop near it. null takes the pin away",
  )
  .optional();
export const IdeaCreate = IdeaFields.extend({ id: Id.optional(), destinationId: KeptWith });
/** What a Trip has instead of what all share. */
const OwnFields = {
  ownNotes: Text.nullable()
    .describe("Notes for this Trip only, shown instead of the shared ones; null goes back to those")
    .optional(),
  ownDurationMin: IdeaFields.shape.durationMin
    .unwrap()
    .nullable()
    .describe("Time spent on this Trip only, in minutes; null goes back to the shared one")
    .optional(),
};
export const IdeaPatch = IdeaFields.extend({
  destinationId: KeptWith,
  ...OwnFields,
  hidden: z
    .boolean()
    .describe("true hides it on this Trip only and takes its Visits off their days; false shows it again")
    .optional(),
}).partial();
/** An Idea that isn't added to a Trip. */
const SpotFields = IdeaFields.omit({ priority: true });
export const SpotCreate = SpotFields.extend({ id: Id.optional() });
export const SpotPatch = SpotFields.partial();
/** What gets a picture from Unsplash; a day goes by its date. */
export const PictureOf = z.discriminatedUnion("of", [
  z.object({ of: z.literal("trip") }),
  z.object({ of: z.literal("destination"), id: Id }),
  z.object({ of: z.literal("day"), date: DateString }),
  z.object({ of: z.literal("idea"), id: Id }),
]);
/** Null takes the picture away. */
export const PicturePick = z.object({
  photoId: z
    .string()
    .regex(/^[\w-]{1,40}$/)
    .nullable(),
});
export const SpotOther = z.object({ other: Id });
/**
 * An Idea from a place search result (`ref`, e.g. "google:ChIJ…") or a pasted map link (`url`).
 * Name, category and the rest default to what the place says; anything sent wins.
 */
export const IdeaFromPlace = IdeaFields.omit({ placeRef: true, lat: true, lng: true, address: true })
  .partial()
  .extend({
    id: Id.optional(),
    destinationId: KeptWith,
    ref: z.string().min(3).max(300).describe("A place ref from a place search").optional(),
    url: z.url().max(2000).describe("A Google Maps, Apple Maps or OpenStreetMap link").optional(),
    /** The Autocomplete session token, so the lookup closes that session. */
    session: z.string().max(200).optional(),
  })
  .refine((v) => (v.ref === undefined) !== (v.url === undefined), "Send either ref or url");
export const SpotFromPlace = z
  .object((({ destinationId: _d, priority: _p, ...shape }) => shape)(IdeaFromPlace.shape))
  .refine((v) => (v.ref === undefined) !== (v.url === undefined), "Send either ref or url");

const EntryFields = z.object({
  anchorTime: TimeString.nullable().optional(),
  durationMin: z
    .number()
    .int()
    .min(0)
    .max(24 * 60)
    .nullable()
    .optional(),
  hopMode: z
    .enum(HOP_MODE)
    .nullable()
    .describe("The mode of the Hop leading here; null follows the travelMode of where it starts")
    .optional(),
  hopMinutes: z
    .number()
    .int()
    .min(0)
    .max(24 * 60)
    .nullable()
    .optional(),
  price: Money.nullable().optional(),
  currency: Currency.nullable().optional(),
  note: z.string().max(2000).nullable().optional(),
});
export const VisitCreate = EntryFields.extend({
  id: Id.optional(),
  kind: z.literal("visit"),
  ideaId: Id,
  dayTripFromId: Id.nullable()
    .describe("Destination id: accepts the Visit as a Day Trip from there, however far it is")
    .optional(),
});
export const NoteCreate = EntryFields.extend({
  id: Id.optional(),
  kind: z.literal("note"),
  note: z.string().min(1).max(2000),
});
export const EntryCreate = z.discriminatedUnion("kind", [VisitCreate, NoteCreate]);
/** Several entries for one date, appended in this order, all or none (agents: ids are made for them). */
export const EntriesCreate = z.object({
  entries: z
    .array(z.discriminatedUnion("kind", [VisitCreate.omit({ id: true }), NoteCreate.omit({ id: true })]))
    .min(1)
    .max(100),
});
/** Several Ideas, each with the Visits that schedule it, all or none. */
export const IdeasCreate = z.object({
  ideas: z
    .array(
      IdeaCreate.omit({ id: true }).extend({
        visits: z
          .array(VisitCreate.omit({ id: true, kind: true, ideaId: true }).extend({ date: DateString }))
          .max(10)
          .describe("Visits to schedule it on, each appended to the end of its date's Day Plan")
          .optional(),
      }),
    )
    .min(1)
    .max(100),
});
export const EntryPatch = EntryFields.extend({ status: z.enum(ENTRY_STATUS) }).partial();
/** Entry ids and derived block keys ("checkOut", "segment:<id>", …) in the new order. */
export const DayOrder = z.object({ ids: z.array(z.string().min(1)) });
export const EntryMove = z.object({ date: DateString });
const EntryIds = z.array(Id).min(1).max(500);
export const EntriesRemove = z.object({ ids: EntryIds });
export const EntriesMove = z.object({ ids: EntryIds, date: DateString });
export const EntriesDayTrip = z.object({
  ids: EntryIds,
  fromDestinationId: Id.nullable().describe(
    "The Destination you make the Day Trip from; null takes the acceptance back",
  ),
});
/** The changes to take back, as a write that can be undone returned them, or from the history. */
export const Undo = z.object({ changes: z.array(Id).min(1).max(5000).describe("Change ids") });
export const DaySettings = z.object({
  title: z
    .string()
    .trim()
    .max(120)
    .nullable()
    .describe(
      'A few words that tell the day from the others, e.g. "Imperial core on foot"; null takes it off',
    )
    .optional(),
  startTime: TimeString.nullable().optional(),
  endTime: TimeString.nullable().optional(),
  notes: Text.optional(),
});

const RelativeDue = z.discriminatedUnion("before", [
  z.object({ days: z.number().int().min(0), before: z.literal("trip_start") }),
  z.object({ days: z.number().int().min(0), before: z.literal("day"), day: z.number().int().min(1) }),
]);
const TodoFields = z.object({
  title: Name,
  notes: Text.optional(),
  linkType: z.enum(["stop", "leg", "stay", "destination", "idea"]).nullable().optional(),
  linkId: Id.nullable().optional(),
  dueDate: DateString.nullable().optional(),
  dueRelative: RelativeDue.nullable().optional(),
});
export const TodoCreate = TodoFields.extend({ id: Id.optional() });
export const TodoPatch = TodoFields.extend({ done: z.boolean() }).partial();

const InboxFields = z.object({
  url: z.url().nullable().optional(),
  title: z.string().max(500).nullable().optional(),
  text: z.string().max(20_000).nullable().optional(),
  destinationHintId: Id.nullable().optional(),
});
export const InboxCreate = InboxFields.extend({ id: Id.optional() });
export const InboxPatch = InboxFields.partial();
export const InboxConvert = IdeaFields.partial().extend({
  ideaId: Id.optional(),
  /** Without a location, the item's Destination hint unless this says otherwise. */
  destinationId: KeptWith,
});

/** What a Document belongs to; for the whole Trip `ownerId` is the Trip's id. */
export const DocumentOwnerRef = z.object({ ownerType: z.enum(DOCUMENT_OWNER), ownerId: Id });
/** The id a document has in Paperless. */
export const PaperlessId = z.number().int().positive();
export const DocumentLink = DocumentOwnerRef.extend({ paperlessId: PaperlessId });
export const DocumentSearch = DocumentOwnerRef.extend({ q: z.string().trim().min(2).max(200) });

export type In<T extends z.ZodType> = z.output<T>;
