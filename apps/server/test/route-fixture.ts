import type { Integrations } from "../src/integrations/types.ts";
import { makeApp } from "./helpers.ts";

export const OWNER = "owner-1";

/**
 * A small Trip built through the API: Seoul Apr 1–5, Busan Apr 5–7, Osaka Apr 7–10, home on Apr 10.
 * Seoul and Osaka have booked Stays, Busan has none; the KTX Seoul→Busan is booked, the ferry
 * Busan→Osaka only planned, and the Legs to and from Home have no Leg Option yet.
 */
export async function routeFixture(integrations: Partial<Integrations> = {}) {
  const t = makeApp({}, {}, integrations);
  const { call } = t;
  const trip = (
    await call(OWNER, "POST", "/trips", {
      name: "Korea → Japan",
      startDate: "2027-04-01",
      endDate: "2027-04-10",
    })
  ).body;
  const base = `/trips/${trip.id}`;
  const dest = async (name: string, timeZone: string, lat: number, lng: number) =>
    (await call(OWNER, "POST", `${base}/destinations`, { name, timeZone, lat, lng })).body;
  const seoulD = await dest("Seoul", "Asia/Seoul", 37.5665, 126.978);
  const busanD = await dest("Busan", "Asia/Seoul", 35.1796, 129.0756);
  const osakaD = await dest("Osaka", "Asia/Tokyo", 34.6937, 135.5023);
  const stop = async (destinationId: string, arriveDate: string, departDate: string) =>
    (await call(OWNER, "POST", `${base}/stops`, { destinationId, arriveDate, departDate })).body;
  const seoul = await stop(seoulD.id, "2027-04-01", "2027-04-05");
  const busan = await stop(busanD.id, "2027-04-05", "2027-04-07");
  const osaka = await stop(osakaD.id, "2027-04-07", "2027-04-10");
  const seoulHotel = (
    await call(OWNER, "POST", `${base}/stops/${seoul.id}/stays`, {
      name: "Hotel Myeongdong",
      lat: 37.5609,
      lng: 126.9862,
      checkInDate: "2027-04-01",
      checkOutDate: "2027-04-05",
      checkInTime: "15:00",
      checkOutTime: "11:00",
      bookingStatus: "booked",
    })
  ).body;
  const osakaHotel = (
    await call(OWNER, "POST", `${base}/stops/${osaka.id}/stays`, {
      name: "Namba Inn",
      checkInDate: "2027-04-07",
      checkOutDate: "2027-04-10",
      bookingStatus: "booked",
    })
  ).body;
  // Every pair of neighbours already has an empty Leg.
  const { legs } = (await call(OWNER, "GET", base)).body;
  const legBetween = (from: { id: string } | null, to: { id: string } | null) =>
    legs.find((l: any) => l.fromStopId === (from?.id ?? null) && l.toStopId === (to?.id ?? null));
  const ktxLeg = legBetween(seoul, busan);
  const ktx = (
    await call(OWNER, "POST", `${base}/legs/${ktxLeg.id}/options`, {
      title: "KTX 09:00",
      bookingStatus: "booked",
      segments: [
        {
          mode: "train",
          carrier: "Korail",
          number: "KTX 101",
          fromName: "Seoul Station",
          fromLat: 37.5547,
          fromLng: 126.9707,
          toName: "Busan Station",
          toLat: 35.1151,
          toLng: 129.0414,
          departDate: "2027-04-05",
          departTime: "13:00",
          departTz: "Asia/Seoul",
          arriveDate: "2027-04-05",
          arriveTime: "15:40",
          arriveTz: "Asia/Seoul",
        },
      ],
    })
  ).body;
  const ferryLeg = legBetween(busan, osaka);
  await call(OWNER, "POST", `${base}/legs/${ferryLeg.id}/options`, {
    title: "Ferry",
    bookingStatus: "planned",
  });
  return {
    ...t,
    trip,
    base,
    seoulD,
    busanD,
    osakaD,
    seoul,
    busan,
    osaka,
    seoulHotel,
    osakaHotel,
    ktxLeg,
    ktx,
    ferryLeg,
    homeLeg: legBetween(null, seoul),
    backLeg: legBetween(osaka, null),
  };
}
