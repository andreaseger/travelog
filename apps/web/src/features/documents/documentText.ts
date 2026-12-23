import type { DocumentReason } from "@travelog/domain/rules";
import { separated } from "../../components/index.ts";
import type { Document, DocumentOwner } from "../../data/documents.ts";
import { formatShortDate, plural } from "../route/format.ts";

// How a Document is told in words, the same in every list.

type Described = Pick<Document, "mime" | "pages" | "date">;

const isImage = (mime: string) => mime.startsWith("image/");

export const documentIcon = (mime: string) => (isImage(mime) ? "image" : "description");

/** "PDF · 2 pages · 3 Dec" */
export function documentMeta({ mime, pages, date }: Described) {
  const kind = isImage(mime) ? "Photo" : mime === "application/pdf" ? "PDF" : "File";
  return separated([kind, !!pages && plural(pages, "page"), date && formatShortDate(date)]);
}

/** Why it may belong there, when looking at that one thing: "Contains DEMO-3307". */
export const containsText = ({ kind, value }: DocumentReason) =>
  `Contains ${kind === "date" ? formatShortDate(value) : value}`;

/** The same where several things are looked at: "The booking reference matches". */
export const matchText = ({ kind, value }: DocumentReason) =>
  ({
    bookingRef: "The booking reference matches",
    name: "It has the name in it",
    date: `It has ${kind === "date" ? formatShortDate(value) : "the date"} in it`,
  })[kind];

export const ownerIcon: Record<DocumentOwner["ownerType"], string> = {
  stay: "bed",
  legOption: "confirmation_number",
  idea: "lightbulb",
  trip: "luggage",
};

/** What the section says while it is empty. */
export const emptyHint: Record<DocumentOwner["ownerType"], string> = {
  stay: "Booking confirmation, invoice, a photo of the way in…",
  legOption: "Tickets, seat reservations…",
  idea: "Tickets, a reservation, a map…",
  trip: "Insurance, visas, a rail pass…",
};

/** Where a link is taken away from: "Remove from this Stay". */
export const ownerWord: Record<DocumentOwner["ownerType"], string> = {
  stay: "this Stay",
  legOption: "this Leg Option",
  idea: "this Idea",
  trip: "the Trip",
};
