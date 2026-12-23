import { describe, expect, test } from "bun:test";
import { bestMatch, type DocumentCandidate, matchDocument } from "../../src/rules/documents.ts";

const hotel: DocumentCandidate = {
  ownerType: "stay",
  ownerId: "lantern",
  bookingRefs: ["DEMO-3307"],
  names: ["Lantern Hotel"],
  cities: ["Osaka", "大阪"],
  dates: ["2027-03-12", "2027-03-15"],
};
const match = (text: string, candidate: Partial<DocumentCandidate> = {}, title = "Scan") =>
  matchDocument({ title, text }, { ...hotel, ...candidate });
const reason = (...args: Parameters<typeof match>) => match(...args)?.reason.kind ?? null;

describe("booking references", () => {
  test("however they are broken up or cased, and only whole", () => {
    for (const text of ["Ref: DEMO-3307.", "demo 3307", "DEMO3307", "DEMO –\n3307"])
      expect(reason(text), text).toBe("bookingRef");
    expect(reason("DEMO-33071")).toBeNull();
    expect(reason("XDEMO-3307")).toBeNull();
    expect(match("", {}, "Booking DEMO-3307")?.reason).toEqual({ kind: "bookingRef", value: "DEMO-3307" });
  });
  test("too short or too plain ones don't count", () => {
    expect(reason("Room 12A", { bookingRefs: ["12A"] })).toBeNull();
    expect(reason("Total 2027", { bookingRefs: ["2027"] })).toBeNull();
    expect(reason("Printed 20270312", { bookingRefs: ["20270312"], dates: [] })).toBeNull();
    expect(reason("Number 884213", { bookingRefs: ["884213"] })).toBe("bookingRef");
  });
  test("one of letters only must stand in capitals", () => {
    expect(reason("the garden is open", { bookingRefs: ["GARDEN"] })).toBeNull();
    expect(reason("PNR QWXYZB", { bookingRefs: ["QWXYZB"] })).toBe("bookingRef");
  });
});

describe("names, cities and dates", () => {
  test("a name counts, a common word or the city's own name doesn't", () => {
    expect(reason("Welcome to the LANTERN  HÔTEL")).toBe("name");
    expect(reason("Our hotel is quiet", { names: ["Hotel"] })).toBeNull();
    expect(reason("Osaka guide", { names: ["Osaka"] })).toBeNull();
    expect(reason("東寺 拝観券です。清水寺", { names: ["Kiyomizu-dera", "清水寺"] })).toBe("name");
  });
  test("a city or one date alone is not enough, both are", () => {
    expect(match("Osaka city map")).toBeNull();
    expect(match("Invoice of 12.03.2027")).toBeNull();
    expect(match("Osaka, 12.03.2027")?.reason).toEqual({ kind: "date", value: "2027-03-12" });
  });
  test("dates in the ways they are written", () => {
    const ways = ["2027-03-12", "12.3.2027", "03/12/2027", "Fri, 12 Mar 2027", "March 12th, 2027"];
    for (const way of [...ways, "12. März 2027", "2027年3月12日", "2027년 3월 12일"])
      expect(reason(`Osaka ${way}`), way).toBe("date");
    expect(reason("Osaka 112.03.2027")).toBeNull();
  });
});

test("the best candidate is suggested, a tie is not", () => {
  const twin = { ...hotel, ownerId: "twin", bookingRefs: ["DEMO-9999"] };
  expect(bestMatch({ title: "", text: "Lantern Hotel, DEMO-9999" }, [hotel, twin])?.ownerId).toBe("twin");
  expect(bestMatch({ title: "", text: "Lantern Hotel" }, [hotel, twin])).toBeNull();
  expect(bestMatch({ title: "", text: "Salary slip" }, [hotel, twin])).toBeNull();
});
