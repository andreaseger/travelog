import { describe, expect, test } from "bun:test";
import { fakePlaces } from "../src/integrations/fakes.ts";
import { createOsmPlaces } from "../src/integrations/osm-places.ts";
import { hasGoodMatch, stackPlaces } from "../src/integrations/place-stack.ts";
import { IntegrationError } from "../src/integrations/types.ts";

const SEOUL = { lat: 37.57, lng: 126.98 };
const PALACE = { ref: "osm:R5501517", name: "Gyeongbokgung Palace", location: { lat: 37.58, lng: 126.977 } };
const G_PALACE = { ...PALACE, ref: "google:palace" };
const ONIGIRI = { ref: "google:onigiri", name: "Yamataro Onigiri", location: { lat: 37.56, lng: 126.99 } };

function setup() {
  const open = fakePlaces([PALACE], {}, "osm");
  const google = fakePlaces([G_PALACE, ONIGIRI]);
  const stack = stackPlaces(open, google);
  const refs = async (input: string, source?: "google") =>
    (await stack.autocomplete(input, "s", SEOUL, "any", source)).map((s) => s.ref);
  return { open, google, stack, refs };
}

describe("one place search over several sources", () => {
  test("Google is asked only for what open data misses, or when the person says so", async () => {
    const f = setup();
    expect(await f.refs("gyeongbok")).toEqual([PALACE.ref]);
    expect(f.google.calls).toHaveLength(0);
    expect(await f.refs("yamataro")).toEqual([ONIGIRI.ref]);
    expect(await f.refs("ya")).toEqual([]);
    expect(f.google.calls).toHaveLength(1);
    expect(await f.refs("gyeongbok", "google")).toEqual([G_PALACE.ref]);
  });

  test("each ref is looked up at its own source", async () => {
    const f = setup();
    expect((await f.stack.details(PALACE.ref)).ref).toBe(PALACE.ref);
    expect((await f.stack.details(ONIGIRI.ref)).ref).toBe(ONIGIRI.ref);
    expect(f.stack.owns("amap:B0FF")).toBe(false);
  });

  test("one source failing leaves the other's answer; a used-up Google quota isn't asked again", async () => {
    const f = setup();
    f.open.autocomplete = async () => {
      throw new IntegrationError("Photon is unreachable");
    };
    expect(await f.refs("yamataro")).toEqual([ONIGIRI.ref]);

    const g = setup();
    let asked = 0;
    g.google.autocomplete = async () => {
      asked++;
      throw new IntegrationError("Google Places answered 429: quota", 502, 429);
    };
    // Nothing found and Google unavailable: the reason is told, not "no places".
    for (const input of ["yamataro", "yamataro o"]) {
      const error = await g.refs(input).catch((err: Error) => err);
      expect(error).toBeInstanceOf(IntegrationError);
    }
    expect(asked).toBe(1);
  });

  test("open data is told to give up soon only while Google can step in", async () => {
    const f = setup();
    const told: unknown[] = [];
    f.open.search = async (_query, _near, options) => {
      told.push(options);
      return [];
    };
    f.google.search = async () => {
      throw new IntegrationError("Google Places answered 429: quota", 502, 429);
    };
    const search = () => f.stack.search("yamataro", SEOUL, { patient: true }).catch(() => {});
    await search();
    await search();
    expect(told).toEqual([{ patient: true, fallback: true }, { patient: true }]);
  });

  test("a good match has every typed word and is not in another part of the world", () => {
    const at = (name: string, lat = 37.58) => [{ name, location: { lat, lng: 126.98 } }];
    expect(hasGoodMatch("gyeongbokg", at("Gyeongbokgung Palace"), SEOUL)).toBe(true);
    expect(hasGoodMatch("Tōdai-ji", at("Todai-ji"), SEOUL)).toBe(true);
    expect(hasGoodMatch("大阪城", at("大阪城天守閣"), SEOUL)).toBe(true);
    expect(hasGoodMatch("Kumataka Shrine", at("Ichiya Shrine"), SEOUL)).toBe(false);
    expect(hasGoodMatch("City Hall Station", at("City Hall Station", 35.1), SEOUL)).toBe(false);
  });
});

test("OpenStreetMap: search is biased, details have local name, hours and website from one lookup", async () => {
  const sent: string[] = [];
  const agents = new Set<string | null>();
  const answer = (url: string) =>
    url.includes("photon")
      ? {
          features: [
            {
              properties: {
                osm_type: "N",
                osm_id: 1412130063,
                osm_key: "amenity",
                osm_value: "cafe",
                name: "Rokumei Coffee",
                street: "Konishi-Sakura-dori",
                city: "Nara",
                country: "Japan",
              },
              geometry: { coordinates: [135.8275, 34.6836] },
            },
          ],
        }
      : [
          {
            osm_type: "node",
            osm_id: 1412130063,
            lat: "34.6836",
            lon: "135.8275",
            category: "amenity",
            type: "cafe",
            name: "Rokumei Coffee",
            display_name: "Rokumei Coffee, Konishi-Sakura-dori, Nara, Japan",
            address: { country_code: "jp" },
            extratags: {
              opening_hours: "Mo-Fr 09:00-18:00; Sa,Su 08:00-18:00",
              website: "https://rokumei.coffee",
            },
            namedetails: { name: "ロクメイコーヒー奈良店", "name:en": "Rokumei Coffee" },
          },
        ];
  const places = createOsmPlaces("Travelog/test", (async (url: string, init: RequestInit) => {
    sent.push(url);
    agents.add(new Headers(init.headers).get("user-agent"));
    return Response.json(answer(url));
  }) as unknown as typeof fetch);

  const [found] = await places.autocomplete("rokumei", "s", { lat: 34.68, lng: 135.8 });
  expect(found).toEqual({
    ref: "osm:N1412130063",
    mainText: "Rokumei Coffee",
    secondaryText: "Konishi-Sakura-dori, Nara, Japan",
    types: ["cafe"],
    location: { lat: 34.6836, lng: 135.8275 },
  });
  expect(new URL(sent[0]!).searchParams.get("lat")).toBe("34.680");
  expect(await places.details(found!.ref)).toMatchObject({
    name: "Rokumei Coffee",
    primaryType: "cafe",
    address: "Konishi-Sakura-dori, Nara, Japan",
    openingHours: { weekdayDescriptions: ["Mo-Fr 09:00-18:00", "Sa,Su 08:00-18:00"] },
    website: "https://rokumei.coffee",
  });
  expect((await places.basics(found!.ref, { language: "ja" })).name).toBe("ロクメイコーヒー奈良店");
  expect(await places.area(found!.ref)).toMatchObject({ countryCode: "JP" });
  expect(sent).toHaveLength(2);
  expect([...agents]).toEqual(["Travelog/test"]);
});
