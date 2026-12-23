import { useEffect, useEffectEvent, useId, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "../../components/Button.tsx";
import { Select, TextArea, TextField } from "../../components/Field.tsx";
import type {
  BookingInput,
  BookingStatusValue,
  LegBookingStatusValue,
  LegOption,
  OptionPatch,
  RouteMutations,
  Segment,
  SegmentInput,
  SegmentMode,
  Stay,
  StayInput,
} from "../../data/route.ts";
import type { Overview } from "../../data/trip.ts";
import { Markdown } from "../board/Markdown.tsx";
import { addDays, SEGMENT_MODE_LABEL } from "@travelog/domain/rules";
import { type City, CityField, type Row } from "../CityField.tsx";
import type { DateRange } from "../dateRange.ts";
import { type CalendarBand, RangeCalendar } from "../RangeCalendar.tsx";
import { rangeSummary } from "../dateRange.ts";
import { StayDatesLine } from "./StayDatesLine.tsx";
import { StayNameField, type StayPlace } from "./StayNameField.tsx";
import { formatDate, moneyInput, parseMoney } from "./format.ts";
import { ModePicker } from "./ModePicker.tsx";
import type { LatLng } from "../../map/types.ts";
import { findDestinations } from "./destinationSearch.ts";
import { RouteMap } from "./RouteMap.tsx";
import { destinationName } from "./RouteTimeline.tsx";
import { newStopDates } from "./timeline.ts";
import styles from "./Route.module.css";

export const bookingStatuses: { value: BookingStatusValue; label: string }[] = [
  { value: "idea", label: "Idea" },
  { value: "planned", label: "Planned" },
  { value: "booked", label: "Booked" },
  { value: "cancelled", label: "Cancelled" },
];

/** A Leg Option can also need no booking: many trains, the ticket bought on the spot. */
export const legBookingStatuses: { value: LegBookingStatusValue; label: string }[] = bookingStatuses.flatMap(
  (s) => (s.value === "booked" ? [s, { value: "noBooking", label: "No booking needed" }] : [s]),
);

const segmentModes = Object.entries(SEGMENT_MODE_LABEL).map(([value, label]) => ({
  value: value as SegmentMode,
  label,
}));

const languages = [
  { value: "", label: "None" },
  { value: "zh-Hans", label: "Chinese (simplified)" },
  { value: "zh-Hant", label: "Chinese (traditional)" },
  { value: "ja", label: "Japanese" },
  { value: "ko", label: "Korean" },
  { value: "th", label: "Thai" },
];
const languageNames = new Intl.DisplayNames(["en"], { type: "language" });

/** The usual scripts, plus `current` when a picked city brought another one (Russian, Greek…). */
export function languageOptions(current: string) {
  if (!current || languages.some((l) => l.value === current)) return languages;
  return [...languages, { value: current, label: languageNames.of(current) ?? current }];
}

/** Every IANA zone the browser knows, for the time zone fields. */
export function TimeZoneList({ id }: { id: string }) {
  const zones = Intl.supportedValuesOf("timeZone");
  return (
    <datalist id={id}>
      {zones.map((zone) => (
        <option key={zone} value={zone}>
          {zone}
        </option>
      ))}
    </datalist>
  );
}

export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export const formText = (data: FormData, name: string) => {
  const value = data.get(name);
  return typeof value === "string" ? value.trim() : "";
};
const text = formText;

/** A Stop's nights on a calendar, in its line colour: "Stop 03 Osaka". */
export function stopBand(
  stop: { number: number; arriveDate: string; departDate: string },
  name: string,
): CalendarBand {
  return {
    start: stop.arriveDate,
    end: stop.departDate,
    label: `Stop ${String(stop.number).padStart(2, "0")} ${name}`,
    colour: `var(--stop-${((stop.number - 1) % 12) + 1})`,
  };
}

const optional = (data: FormData, name: string) => text(data, name) || null;

function FormShell({
  onSubmit,
  onCancel,
  submitLabel,
  busy,
  error,
  children,
  label,
}: {
  onSubmit: (data: FormData) => void;
  onCancel: () => void;
  submitLabel: string;
  busy: boolean;
  error?: string | null;
  children: ReactNode;
  label: string;
}) {
  return (
    <form
      className={styles.form}
      aria-label={label}
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        onSubmit(new FormData(event.currentTarget));
      }}
    >
      {children}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.formActions}>
        <Button variant="quiet" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" busy={busy}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

/** Where the New Stop is going, before it is saved: a pin on the map. */
export type StopPreview = { position: LatLng; label: string };

/** What the New Stop's Destination is so far. */
type Choice =
  | { kind: "search"; text: string }
  | { kind: "known"; id: string }
  | { kind: "new"; name: string; city: City | null };

/**
 * A new Stop at `position`. One Destination field: typing lists the Trip's Destinations that
 * match, then cities. Picking a Destination is all it needs; picking a city, or Enter on a name
 * nothing matches, opens the New Destination fields (name, local name, language, time zone),
 * filled in from the city. A Stop has to be within the Trip's dates: days outside them can't be
 * picked, and adding a Stop never moves them. `onPreview` gets the place to pin on the map; `showMap` draws that map in
 * the form, for the phone, where the Route map is hidden behind the sheet.
 */
export function StopForm({
  overview,
  position,
  mutations,
  onDone,
  onCancel,
  onPreview,
  showMap,
  start = null,
}: {
  overview: Overview;
  position: number;
  /** The Destination to open with: one of the Trip's, or a new one from a city. */
  start?: { destinationId: string } | { city: City } | null;
  mutations: RouteMutations;
  onDone: (stopId: string) => void;
  onCancel: () => void;
  onPreview?: (preview: StopPreview | null) => void;
  showMap?: boolean;
}) {
  const [choice, setChoice] = useState<Choice>(() =>
    !start
      ? { kind: "search", text: "" }
      : "city" in start
        ? { kind: "new", name: start.city.name, city: start.city }
        : { kind: "known", id: start.destinationId },
  );
  const [highlight, setHighlight] = useState<Row | null>(null);
  const [error, setError] = useState<string | null>(null);
  const zonesId = useId();
  const [dates, setDates] = useState<DateRange>(() => {
    const suggested = newStopDates(overview, position);
    return { start: suggested.arriveDate, end: suggested.departDate };
  });
  const before = overview.stops[position - 1];
  const defaultZone =
    overview.destinations.find((d) => d.id === before?.destinationId)?.timeZone ?? browserTimeZone();
  // A picked city fills these in; they stay editable.
  const city = start && "city" in start ? start.city : null;
  const [localName, setLocalName] = useState(city?.localName ?? "");
  const [lang, setLang] = useState(city?.lang ?? "");
  const [timeZone, setTimeZone] = useState(city?.timeZone || defaultZone);
  const startNew = (name: string, city: City | null) => {
    setLocalName(city?.localName ?? "");
    setLang(city?.lang ?? "");
    setTimeZone(city?.timeZone ?? defaultZone);
    setChoice({ kind: "new", name, city });
    setHighlight(null);
  };
  const busy = mutations.createDestination.isPending || mutations.createStop.isPending;

  const preview = stopPreview(overview, choice, highlight);
  const previewKey = preview && `${preview.label}|${preview.position.lat}|${preview.position.lng}`;
  const emitPreview = useEffectEvent(() => onPreview?.(preview));
  useEffect(() => emitPreview(), [previewKey]);
  const clearPreview = useEffectEvent(() => onPreview?.(null));
  useEffect(() => () => clearPreview(), []);

  const submit = async (data: FormData) => {
    setError(null);
    if (choice.kind === "search")
      return setError(
        "Choose a Destination: one of this Trip's, or a city for a New Destination (Enter takes the name as typed).",
      );
    const arriveDate = text(data, "arriveDate");
    const departDate = text(data, "departDate");
    if (!arriveDate) return setError("Pick the day you arrive on the calendar.");
    if (!departDate) return setError("Pick the day you leave on the calendar.");
    if (departDate <= arriveDate) return setError("The Stop must end after it starts.");
    try {
      let destinationId: string;
      if (choice.kind === "known") destinationId = choice.id;
      else {
        const { city } = choice;
        destinationId = crypto.randomUUID();
        await mutations.createDestination.mutateAsync({
          id: destinationId,
          name: text(data, "name"),
          localName: localName.trim() || null,
          lang: lang || null,
          timeZone: timeZone.trim(),
          countryCode: city?.countryCode || null,
          placeRef: city?.placeRef ?? null,
          lat: city?.lat ?? null,
          lng: city?.lng ?? null,
        });
      }
      const id = crypto.randomUUID();
      await mutations.createStop.mutateAsync({ id, destinationId, arriveDate, departDate, position });
      onDone(id);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <FormShell
      label="New Stop"
      onSubmit={(d) => void submit(d)}
      onCancel={onCancel}
      submitLabel="Add Stop"
      busy={busy}
      error={error}
    >
      {choice.kind === "new" ? (
        <fieldset className={styles.fieldset}>
          <legend>New Destination</legend>
          <div className={styles.nameRow}>
            <TextField
              label="Name"
              name="name"
              required
              autoComplete="off"
              // oxlint-disable-next-line jsx-a11y/no-autofocus -- the field the Destination field turned into
              autoFocus
              value={choice.name}
              onChange={(e) => setChoice({ ...choice, name: e.target.value })}
            />
            <Button
              variant="quiet"
              icon="search"
              onClick={() => setChoice({ kind: "search", text: choice.name })}
            >
              Change
            </Button>
          </div>
          <div className={styles.fieldRow}>
            <TextField
              label="Local name"
              name="localName"
              autoComplete="off"
              lang={lang || undefined}
              value={localName}
              onChange={(e) => setLocalName(e.target.value)}
            />
            <Select label="Script" name="lang" value={lang} onChange={(e) => setLang(e.target.value)}>
              {languageOptions(lang).map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </Select>
          </div>
          <TextField
            label="Time zone"
            name="timeZone"
            required
            list={zonesId}
            value={timeZone}
            onChange={(e) => setTimeZone(e.target.value)}
            autoComplete="off"
            hint={
              choice.city?.country
                ? `From ${choice.city.name}, ${choice.city.country}`
                : "IANA name: Region/City"
            }
          />
          <TimeZoneList id={zonesId} />
        </fieldset>
      ) : (
        <CityField
          label="Destination"
          name="destination"
          defaultValue={choice.kind === "search" ? choice.text : destinationName(overview, choice.id).name}
          placeholder={overview.destinations.length ? "Type a Destination or a city" : "Start typing a city"}
          required
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- the panel opens to this one field
          autoFocus
          known={{
            heading: "In this Trip",
            find: (q) => findDestinations(overview, q),
            onPick: (known) => setChoice({ kind: "known", id: known.id }),
          }}
          create={{
            label: (name) => `New Destination “${name}”`,
            onCreate: (name) => startNew(name, null),
          }}
          onPick={(city) => (city ? startNew(city.name, city) : setChoice({ kind: "search", text: "" }))}
          onHighlight={setHighlight}
        />
      )}
      {showMap && preview && (
        <RouteMap overview={overview} preview={preview} interactive={false} className={styles.formMap} />
      )}
      <RangeCalendar
        label="Arrive and Depart"
        unit="nights"
        value={dates}
        onChange={setDates}
        names={{ start: "arriveDate", end: "departDate" }}
        ends={{ start: "Arrive", end: "Depart" }}
        prompts={{ start: "Pick the day you arrive", end: "pick the day you leave" }}
        min={overview.trip.startDate}
        max={overview.trip.endDate}
        trip={{
          start: overview.trip.startDate,
          end: overview.trip.endDate,
          outside: "Outside the Trip: change the Trip's dates first",
        }}
        bands={overview.stops.map((s) => stopBand(s, destinationName(overview, s.destinationId).name))}
        note={`The Trip runs ${formatDate(overview.trip.startDate)} → ${formatDate(overview.trip.endDate)}.`}
      />
    </FormShell>
  );
}

/**
 * The pin for a New Stop: the Destination or city it is going to, or the option the keyboard is on
 * while searching. A name typed by hand has no place, so no pin.
 */
function stopPreview(overview: Overview, choice: Choice, highlight: Row | null): StopPreview | null {
  const at = (p: { lat: number | null; lng: number | null; name: string } | null | undefined) =>
    p && p.lat !== null && p.lng !== null ? { position: { lat: p.lat, lng: p.lng }, label: p.name } : null;
  const destination = (id: string) => overview.destinations.find((d) => d.id === id);
  if (choice.kind === "known") return at(destination(choice.id));
  if (choice.kind === "new") return choice.city && at({ ...choice.city, name: choice.name });
  if (!highlight) return null;
  if ("known" in highlight) return at(destination(highlight.known.id));
  if ("city" in highlight) return at(highlight.city);
  return null;
}

/** A new Stay's times, which most hotels use; editing keeps the stored ones. */
export const DEFAULT_CHECK_IN = "14:00";
export const DEFAULT_CHECK_OUT = "10:00";

/**
 * Add or edit a Stay. Its dates start as the Stop's (or the Stay's own) on one line, and Change
 * opens the calendar. The name searches hotels near the Destination when `search` is given and
 * the server has a Google key; a picked place is linked by its ref.
 */
export function StayForm({
  stop,
  stay,
  currency,
  busy,
  search,
  pickDates = false,
  onSubmit,
  onCancel,
}: {
  /** The Stop and its Destination's name: its nights are marked, and the calendar stays near them. */
  stop: { number: number; arriveDate: string; departDate: string; name: string };
  stay?: Stay;
  currency: string;
  busy: boolean;
  /** Where the name's place search looks: the Stop's Destination. */
  search?: { tripId: string; destinationId: string };
  /** Opens with the calendar, to change its dates. */
  pickDates?: boolean;
  onSubmit: (values: StayInput) => Promise<unknown>;
  onCancel: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [dates, setDates] = useState<DateRange>({
    start: stay?.checkInDate ?? stop.arriveDate,
    end: stay?.checkOutDate ?? stop.departDate,
  });
  const [calendar, setCalendar] = useState(pickDates);
  const [name, setName] = useState(stay?.name ?? "");
  const [place, setPlace] = useState<StayPlace | null>(
    stay?.placeRef ? { ref: stay.placeRef, where: null } : null,
  );
  // One Autocomplete session from the first keystroke to saving the picked place.
  const [session] = useState(() => crypto.randomUUID());
  const stayCurrency = stay?.currency ?? currency;
  // Two weeks either side of the Stop, and wherever the Stay already is.
  const near = { min: addDays(stop.arriveDate, -14), max: addDays(stop.departDate, 14) };
  const min = stay && stay.checkInDate < near.min ? stay.checkInDate : near.min;
  const max = stay && stay.checkOutDate > near.max ? stay.checkOutDate : near.max;
  const prompts = { start: "Pick the check-in day", end: "pick the check-out day" };
  const submit = async (data: FormData) => {
    setError(null);
    const checkInDate = text(data, "checkInDate");
    const checkOutDate = text(data, "checkOutDate");
    if (!checkInDate) return setError("Pick the check-in day on the calendar.");
    if (!checkOutDate) return setError("Pick the check-out day on the calendar.");
    if (checkOutDate <= checkInDate) return setError("Check-out must be after check-in.");
    const cur = text(data, "currency").toUpperCase() || currency;
    const priceText = text(data, "price");
    const price = priceText ? parseMoney(priceText, cur) : null;
    if (priceText && price === null) return setError("The price must be a number.");
    try {
      await onSubmit({
        name: name.trim(),
        placeRef: place?.ref ?? null,
        ...(place && place.ref !== stay?.placeRef ? { session } : {}),
        checkInDate,
        checkOutDate,
        checkInTime: optional(data, "checkInTime"),
        checkOutTime: optional(data, "checkOutTime"),
        bookingStatus: text(data, "bookingStatus") as BookingStatusValue,
        address: optional(data, "address"),
        bookingRef: optional(data, "bookingRef"),
        price,
        currency: price === null ? null : cur,
      });
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <FormShell
      label={stay ? `Edit ${stay.name}` : "New Stay"}
      onSubmit={(d) => void submit(d)}
      onCancel={onCancel}
      submitLabel={stay ? "Save Stay" : "Add Stay"}
      busy={busy}
      error={error}
    >
      <StayNameField
        value={name}
        onChange={setName}
        place={place}
        onPlace={setPlace}
        search={search ? { ...search, session } : null}
      />
      {calendar ? (
        <RangeCalendar
          label="Check-in and Check-out"
          unit="nights"
          value={dates}
          onChange={setDates}
          names={{ start: "checkInDate", end: "checkOutDate" }}
          ends={{ start: "Check-in", end: "Check-out" }}
          prompts={prompts}
          min={min}
          max={max}
          bands={[stopBand(stop, stop.name)]}
          bandsLabel="Nights at this Stop"
        />
      ) : (
        <StayDatesLine summary={rangeSummary(dates, "nights", prompts)} onChange={() => setCalendar(true)}>
          <input type="hidden" name="checkInDate" value={dates.start ?? ""} />
          <input type="hidden" name="checkOutDate" value={dates.end ?? ""} />
        </StayDatesLine>
      )}
      <div className={styles.fieldRow}>
        <TextField
          label="Check-in time"
          name="checkInTime"
          type="time"
          mono
          defaultValue={stay ? (stay.checkInTime ?? "") : DEFAULT_CHECK_IN}
        />
        <TextField
          label="Check-out time"
          name="checkOutTime"
          type="time"
          mono
          defaultValue={stay ? (stay.checkOutTime ?? "") : DEFAULT_CHECK_OUT}
        />
      </div>
      <Select label="Booking Status" name="bookingStatus" defaultValue={stay?.bookingStatus ?? "planned"}>
        {bookingStatuses.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </Select>
      <TextField
        label="Address"
        name="address"
        defaultValue={stay?.address ?? ""}
        autoComplete="off"
        hint={place ? "Your own copy, for the driver: Google's address isn't stored." : undefined}
      />
      <div className={styles.fieldRow}>
        <TextField
          label="Price"
          name="price"
          inputMode="decimal"
          mono
          defaultValue={moneyInput(stay?.price, stayCurrency)}
        />
        <TextField label="Currency" name="currency" mono maxLength={3} defaultValue={stayCurrency} />
      </div>
      <TextField
        label="Booking reference"
        name="bookingRef"
        mono
        defaultValue={stay?.bookingRef ?? ""}
        autoComplete="off"
      />
    </FormShell>
  );
}

/** Where a Leg starts or ends: the place, its time zone, and the day you'd leave or arrive. */
export type LegPlace = { name: string; timeZone: string; date: string };

/**
 * A Leg Option's mode and title. An empty title is the mode's name ("Train"), which then follows
 * the mode; the server keeps track of which titles were given.
 */
export function OptionEditForm({
  option,
  busy,
  full = false,
  onSubmit,
  onCancel,
}: {
  option: LegOption;
  busy: boolean;
  /** Also its Booking Status, price and notes: the Leg's All details page. */
  full?: boolean;
  onSubmit: (patch: OptionPatch) => Promise<unknown>;
  onCancel: () => void;
}) {
  const [mode, setMode] = useState<SegmentMode | null>(option.mode);
  const [error, setError] = useState<string | null>(null);
  const currency = option.currency ?? "EUR";
  const submit = async (data: FormData) => {
    setError(null);
    const title = text(data, "title");
    if (!title && !mode && option.segments.length === 0) return setError("Pick a mode or give it a title.");
    let more: OptionPatch = {};
    if (full) {
      const cur = text(data, "currency").toUpperCase() || currency;
      const priceText = text(data, "price");
      const price = priceText ? parseMoney(priceText, cur) : null;
      if (priceText && price === null) return setError("The price must be a number.");
      more = {
        bookingStatus: text(data, "bookingStatus") as LegBookingStatusValue,
        price,
        currency: price === null ? null : cur,
        notes: text(data, "notes"),
      };
    }
    try {
      await onSubmit({ mode, title: title || null, ...more });
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <FormShell
      label={`Edit ${option.title}`}
      onSubmit={(d) => void submit(d)}
      onCancel={onCancel}
      submitLabel="Save"
      busy={busy}
      error={error}
    >
      <ModePicker value={mode} onChange={setMode} clearable={full} />
      <TextField
        label="Title"
        name="title"
        autoComplete="off"
        defaultValue={option.titleCustom ? option.title : ""}
        placeholder={mode ? SEGMENT_MODE_LABEL[mode] : "e.g. KTX 09:00"}
        hint={mode ? "Leave it empty and the title follows the mode." : undefined}
      />
      {full && (
        <>
          <div className={styles.fieldRow3}>
            <Select label="Booking Status" name="bookingStatus" defaultValue={option.bookingStatus}>
              {legBookingStatuses.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
            <TextField
              label="Price"
              name="price"
              inputMode="decimal"
              mono
              defaultValue={moneyInput(option.price, currency)}
            />
            <TextField label="Currency" name="currency" mono maxLength={3} defaultValue={currency} />
          </div>
          <TextArea label="Notes" name="notes" rows={3} defaultValue={option.notes} />
        </>
      )}
    </FormShell>
  );
}

/**
 * The booking of a Leg Option that is one ride: when it leaves and arrives, the booking reference
 * and seat, and the carrier and number if you like. The mode is the Leg Option's, and the times
 * are local at the Leg's two ends. A booking reference ticks Booked, until you untick it.
 */
export function BookingForm({
  option,
  from,
  to,
  busy,
  onSubmit,
  onCancel,
}: {
  option: LegOption;
  from: LegPlace;
  to: LegPlace;
  busy: boolean;
  onSubmit: (values: BookingInput) => Promise<unknown>;
  onCancel: () => void;
}) {
  const segment = option.segments[0];
  const [departDate, setDepartDate] = useState(segment?.departDate ?? from.date);
  const [arriveDate, setArriveDate] = useState<string | null>(segment?.arriveDate ?? null);
  const [booked, setBooked] = useState(
    option.bookingStatus === "booked" || option.bookingStatus === "noBooking",
  );
  const [bookedTouched, setBookedTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (data: FormData) => {
    setError(null);
    try {
      await onSubmit({
        departDate: text(data, "departDate"),
        departTime: text(data, "departTime"),
        arriveDate: text(data, "arriveDate"),
        arriveTime: text(data, "arriveTime"),
        bookingRef: optional(data, "bookingRef"),
        seat: optional(data, "seat"),
        carrier: optional(data, "carrier"),
        number: optional(data, "number"),
        booked,
      });
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <FormShell
      label={`Booking for ${option.title}`}
      onSubmit={(d) => void submit(d)}
      onCancel={onCancel}
      submitLabel="Save booking"
      busy={busy}
      error={error}
    >
      <div className={styles.fieldRow}>
        <TextField
          label="Depart"
          name="departDate"
          type="date"
          required
          value={departDate}
          onChange={(e) => setDepartDate(e.target.value)}
        />
        <TextField
          label="Time"
          name="departTime"
          type="time"
          mono
          required
          defaultValue={segment?.departTime}
          hint={`Local time in ${segment?.fromName ?? from.name}`}
        />
      </div>
      <div className={styles.fieldRow}>
        <TextField
          label="Arrive"
          name="arriveDate"
          type="date"
          required
          value={arriveDate ?? departDate}
          onChange={(e) => setArriveDate(e.target.value)}
        />
        <TextField
          label="Time"
          name="arriveTime"
          type="time"
          mono
          required
          defaultValue={segment?.arriveTime}
          hint={`Local time in ${segment?.toName ?? to.name}`}
        />
      </div>
      <div className={styles.fieldRow}>
        <TextField
          label="Booking reference"
          name="bookingRef"
          mono
          autoComplete="off"
          defaultValue={segment?.bookingRef ?? ""}
          onChange={(e) => {
            if (!bookedTouched && e.target.value.trim()) setBooked(true);
          }}
        />
        <TextField label="Seat" name="seat" mono autoComplete="off" defaultValue={segment?.seat ?? ""} />
      </div>
      <div className={styles.fieldRow}>
        <TextField label="Carrier" name="carrier" autoComplete="off" defaultValue={segment?.carrier ?? ""} />
        <TextField
          label="Number"
          name="number"
          mono
          autoComplete="off"
          defaultValue={segment?.number ?? ""}
        />
      </div>
      <label className={styles.check}>
        <input
          type="checkbox"
          name="booked"
          checked={booked}
          onChange={(e) => {
            setBookedTouched(true);
            setBooked(e.target.checked);
          }}
        />
        <span>
          Booked
          <small>{booked ? "Marks it booked." : "Leaves it as planned, without a ticket yet."}</small>
        </span>
      </label>
    </FormShell>
  );
}

/**
 * One Segment with every field: the Leg's All details page, where Stopovers and changes of mode
 * are entered, and where an agent's extra fields (platform, coach, codes) can be seen and fixed.
 */
export function SegmentForm({
  segment,
  defaults,
  destinations,
  busy,
  onSubmit,
  onCancel,
}: {
  segment?: Segment;
  /** For a new Segment: its mode and where it starts and ends. */
  defaults: { mode: SegmentMode; from: LegPlace; to: LegPlace };
  /** The Trip's Destinations, for the Stopover after this Segment. */
  destinations: readonly { id: string; name: string }[];
  busy: boolean;
  onSubmit: (values: SegmentFormValues) => Promise<unknown>;
  onCancel: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const zonesId = useId();
  const submit = async (data: FormData) => {
    setError(null);
    const values = {
      mode: text(data, "mode") as SegmentMode,
      carrier: optional(data, "carrier"),
      number: optional(data, "number"),
      fromName: text(data, "fromName"),
      fromCode: optional(data, "fromCode"),
      toName: text(data, "toName"),
      toCode: optional(data, "toCode"),
      departDate: text(data, "departDate"),
      departTime: text(data, "departTime"),
      departTz: text(data, "departTz"),
      arriveDate: text(data, "arriveDate"),
      arriveTime: text(data, "arriveTime"),
      arriveTz: text(data, "arriveTz"),
      seat: optional(data, "seat"),
      coach: optional(data, "coach"),
      platform: optional(data, "platform"),
      bookingRef: optional(data, "bookingRef"),
      stopoverDestinationId: optional(data, "stopoverDestinationId"),
      notes: text(data, "notes"),
    };
    if (values.arriveDate < values.departDate) return setError("A Segment can't arrive before it departs.");
    try {
      await onSubmit(values);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const s = segment;
  return (
    <FormShell
      label={s ? "Edit Segment" : "New Segment"}
      onSubmit={(d) => void submit(d)}
      onCancel={onCancel}
      submitLabel={s ? "Save Segment" : "Add Segment"}
      busy={busy}
      error={error}
    >
      <TimeZoneList id={zonesId} />
      <div className={styles.fieldRow3}>
        <Select label="Mode" name="mode" defaultValue={s?.mode ?? defaults.mode}>
          {segmentModes.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </Select>
        <TextField label="Carrier" name="carrier" autoComplete="off" defaultValue={s?.carrier ?? ""} />
        <TextField label="Number" name="number" mono autoComplete="off" defaultValue={s?.number ?? ""} />
      </div>
      <div className={styles.fieldRow}>
        <TextField label="From" name="fromName" required defaultValue={s?.fromName ?? defaults.from.name} />
        <TextField label="From code" name="fromCode" mono maxLength={20} defaultValue={s?.fromCode ?? ""} />
      </div>
      <div className={styles.fieldRow3}>
        <TextField
          label="Depart date"
          name="departDate"
          type="date"
          required
          defaultValue={s?.departDate ?? defaults.from.date}
        />
        <TextField
          label="Depart time"
          name="departTime"
          type="time"
          mono
          required
          defaultValue={s?.departTime}
        />
        <TextField
          label="Time zone"
          name="departTz"
          required
          list={zonesId}
          autoComplete="off"
          defaultValue={s?.departTz ?? defaults.from.timeZone}
        />
      </div>
      <div className={styles.fieldRow}>
        <TextField label="To" name="toName" required defaultValue={s?.toName ?? defaults.to.name} />
        <TextField label="To code" name="toCode" mono maxLength={20} defaultValue={s?.toCode ?? ""} />
      </div>
      <div className={styles.fieldRow3}>
        <TextField
          label="Arrive date"
          name="arriveDate"
          type="date"
          required
          defaultValue={s?.arriveDate ?? defaults.from.date}
        />
        <TextField
          label="Arrive time"
          name="arriveTime"
          type="time"
          mono
          required
          defaultValue={s?.arriveTime}
        />
        <TextField
          label="Time zone"
          name="arriveTz"
          required
          list={zonesId}
          autoComplete="off"
          defaultValue={s?.arriveTz ?? defaults.to.timeZone}
        />
      </div>
      <div className={styles.fieldRow}>
        <TextField
          label="Booking reference"
          name="bookingRef"
          mono
          autoComplete="off"
          defaultValue={s?.bookingRef ?? ""}
        />
        <TextField label="Seat" name="seat" mono autoComplete="off" defaultValue={s?.seat ?? ""} />
        <TextField label="Coach" name="coach" mono autoComplete="off" defaultValue={s?.coach ?? ""} />
        <TextField
          label="Platform"
          name="platform"
          mono
          autoComplete="off"
          defaultValue={s?.platform ?? ""}
        />
      </div>
      <Select
        label="Stopover after this Segment"
        name="stopoverDestinationId"
        defaultValue={s?.stopoverDestinationId ?? ""}
      >
        <option value="">None</option>
        {destinations.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </Select>
      <TextArea label="Notes" name="notes" rows={3} defaultValue={s?.notes ?? ""} />
    </FormShell>
  );
}

export type SegmentFormValues = Omit<SegmentInput, "id" | "position"> & { mode: SegmentMode };

/** Markdown notes: shown as written, edited in a text area. */
export function NotesEditor({
  label,
  value,
  hint,
  busy,
  onSave,
}: {
  label: string;
  value: string;
  /** What to write here, shown while there is nothing. */
  hint?: string;
  busy: boolean;
  onSave: (value: string) => Promise<unknown>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  if (!editing)
    return (
      <div className={styles.section}>
        {value.trim() ? (
          <Markdown source={value} />
        ) : (
          <p className={styles.muted}>{hint ?? "No notes yet."}</p>
        )}
        <div className={styles.actions}>
          <Button
            icon={hint && !value.trim() ? "add" : "edit"}
            onClick={() => {
              setDraft(value);
              setEditing(true);
            }}
          >
            {hint && !value.trim() ? "Add notes" : "Edit notes"}
          </Button>
        </div>
      </div>
    );
  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        void onSave(draft).then(() => setEditing(false));
      }}
    >
      <TextArea
        label={label}
        rows={12}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        hint="Markdown: ## for a heading, - for a list."
      />
      <div className={styles.formActions}>
        <Button variant="quiet" onClick={() => setEditing(false)}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" busy={busy}>
          Save notes
        </Button>
      </div>
    </form>
  );
}
