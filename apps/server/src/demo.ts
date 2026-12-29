// A fictional demo Trip "Korea → Japan", under way so that today is about Day 21.
// Places are real, everything personal (bookings, references, notes) is made up.
// Used by the seed script and by the E2E-only /api/test/seed endpoint.

import type { Db } from "@travelog/domain/db";
import { schema } from "@travelog/domain/db";
import { addDays } from "@travelog/domain/rules";
import { eq } from "drizzle-orm";
import type { IdeaCategory, Priority } from "@travelog/domain/schema";
import type { PlaceDetails } from "./integrations/types.ts";

export function seedDemoTrip(db: Db, userId: string, now = new Date()) {
  // Day 21 is in Osaka: today is the date there, as the app reckons it, whatever the server's zone.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo" }).format(now);
  const TODAY = 21;
  /** The date of Day n. */
  const day = (n: number) => addDays(today, n - TODAY);
  const id = () => crypto.randomUUID();

  const KST = "Asia/Seoul";
  const JST = "Asia/Tokyo";
  const HOME = "Europe/Vienna";

  return db.transaction((tx) => {
    const tripId = id();
    tx.insert(schema.trip)
      .values({
        id: tripId,
        name: "Korea → Japan",
        startDate: day(1),
        endDate: day(49),
        homeName: "Vienna",
        homeTimeZone: HOME,
        localNames: ["ko", "ja"],
        notes:
          "## Money\nT-money in Korea, Suica in Japan. Most places take cards; carry some cash for markets.\n\n## Phone\neSIM covers both countries.",
      })
      .run();
    tx.insert(schema.tripMember).values({ tripId, userId, role: "owner" }).run();

    const destination = (
      name: string,
      localName: string,
      lang: string,
      countryCode: string,
      lat: number,
      lng: number,
      timeZone: string,
      extra: Partial<typeof schema.destination.$inferInsert> = {},
    ) => {
      const destId = id();
      tx.insert(schema.destination)
        .values({ id: destId, tripId, name, localName, lang, countryCode, lat, lng, timeZone, ...extra })
        .run();
      return destId;
    };
    const seoul = destination("Seoul", "서울", "ko", "KR", 37.5665, 126.978, KST, {
      notes: "Subway runs until about midnight. Many museums close on Mondays.",
    });
    const busan = destination("Busan", "부산", "ko", "KR", 35.1796, 129.0756, KST);
    const osaka = destination("Osaka", "大阪", "ja", "JP", 34.6937, 135.5023, JST, {
      notes: "ICOCA and Suica both work. Dotonbori is busiest after 19:00.",
    });
    const kyoto = destination("Kyoto", "京都", "ja", "JP", 35.0116, 135.7681, JST);
    const tokyo = destination("Tokyo", "東京", "ja", "JP", 35.6762, 139.6503, JST);

    // Stops: Seoul 12 nights, Busan 5, Osaka 7, Kyoto 6, Tokyo 17.
    const stops = [
      [seoul, 2, 14],
      [busan, 14, 19],
      [osaka, 19, 26],
      [kyoto, 26, 32],
      [tokyo, 32, 49],
    ].map(([destinationId, from, to], position) => {
      const stopId = id();
      tx.insert(schema.stop)
        .values({
          id: stopId,
          tripId,
          destinationId: destinationId as string,
          position,
          arriveDate: day(from as number),
          departDate: day(to as number),
        })
        .run();
      return stopId;
    });
    const [seoulStop, busanStop, osakaStop, kyotoStop, tokyoStop] = stops as [
      string,
      string,
      string,
      string,
      string,
    ];

    const stay = (
      stopId: string,
      name: string,
      lat: number,
      lng: number,
      checkIn: number,
      checkOut: number,
      bookingStatus: "planned" | "booked",
      extra: Partial<typeof schema.stay.$inferInsert> = {},
    ) =>
      tx
        .insert(schema.stay)
        .values({
          id: id(),
          stopId,
          name,
          lat,
          lng,
          checkInDate: day(checkIn),
          checkOutDate: day(checkOut),
          checkInTime: "15:00",
          checkOutTime: "11:00",
          bookingStatus,
          ...extra,
        })
        .run();
    stay(seoulStop, "Myeongdong Garden Hotel", 37.5609, 126.9862, 2, 14, "booked", {
      address: "Myeongdong-gil, Jung-gu, Seoul",
      price: 1_176_000,
      currency: "KRW",
      bookingRef: "DEMO-SEL-1042",
    });
    stay(busanStop, "Haeundae Sea Breeze Guesthouse", 35.1587, 129.1604, 14, 19, "booked", {
      checkOutTime: "09:00",
      price: 325_000,
      currency: "KRW",
      bookingRef: "DEMO-PUS-2213",
    });
    stay(osakaStop, "Namba Lantern Inn", 34.6664, 135.5011, 19, 26, "booked", {
      address: "Namba, Chuo-ku, Osaka",
      price: 112_000,
      currency: "JPY",
      bookingRef: "DEMO-OSA-3307",
      notes:
        "Way in: exit 14 of Namba station, then left past the arcade.\n\n- The key box is **beside the lift**\n- Breakfast from 07:00 on the 2nd floor",
    });
    // The deliberate Conflict: booked from Day 25, but the Kyoto Stop now starts on Day 26.
    stay(kyotoStop, "Gion Machiya Stay", 35.0037, 135.7788, 25, 32, "booked", {
      price: 154_000,
      currency: "JPY",
      bookingRef: "DEMO-KYO-4471",
    });
    stay(tokyoStop, "Asakusa Riverside Hotel", 35.7101, 139.7981, 32, 49, "planned", {
      checkOutTime: "10:00",
    });

    const leg = (fromStopId: string | null, toStopId: string | null) => {
      const legId = id();
      tx.insert(schema.leg).values({ id: legId, tripId, fromStopId, toStopId }).run();
      return legId;
    };
    type Seg = Omit<typeof schema.segment.$inferInsert, "legOptionId" | "position">;
    const option = (
      legId: string,
      title: string,
      bookingStatus: "idea" | "planned" | "booked",
      segments: Seg[],
      selected: boolean,
      price?: [number, string],
    ) => {
      const optionId = id();
      tx.insert(schema.legOption)
        .values({
          id: optionId,
          legId,
          title,
          titleCustom: true,
          bookingStatus,
          price: price?.[0],
          currency: price?.[1],
        })
        .run();
      segments.forEach((s, position) =>
        tx
          .insert(schema.segment)
          .values({ id: id(), ...s, legOptionId: optionId, position })
          .run(),
      );
      if (selected)
        tx.update(schema.leg).set({ selectedOptionId: optionId }).where(eq(schema.leg.id, legId)).run();
    };

    const toSeoul = leg(null, seoulStop);
    option(
      toSeoul,
      "Fly VIE → ICN",
      "booked",
      [
        {
          mode: "flight",
          carrier: "Korean Air",
          number: "KE 9934",
          fromName: "Vienna",
          fromCode: "VIE",
          toName: "Incheon",
          toCode: "ICN",
          toLat: 37.4602,
          toLng: 126.4407,
          departDate: day(1),
          departTime: "19:25",
          departTz: HOME,
          arriveDate: day(2),
          arriveTime: "14:15",
          arriveTz: KST,
          seat: "34K",
          bookingRef: "DEMO7Q",
        },
      ],
      true,
      [912_00, "EUR"],
    );

    const toBusan = leg(seoulStop, busanStop);
    option(
      toBusan,
      "KTX 10:00",
      "booked",
      [
        {
          mode: "train",
          carrier: "Korail",
          number: "KTX 9017",
          fromName: "Seoul Station",
          fromLat: 37.5547,
          fromLng: 126.9707,
          toName: "Busan Station",
          toLat: 35.1151,
          toLng: 129.0414,
          departDate: day(14),
          departTime: "10:00",
          departTz: KST,
          arriveDate: day(14),
          arriveTime: "12:40",
          arriveTz: KST,
          coach: "Car 7",
          seat: "11A",
          bookingRef: "DEMO-KTX-58",
        },
      ],
      true,
      [59_800, "KRW"],
    );
    option(
      toBusan,
      "Express bus",
      "idea",
      [
        {
          mode: "bus",
          fromName: "Seoul Express Bus Terminal",
          toName: "Busan Sasang Terminal",
          departDate: day(14),
          departTime: "09:00",
          departTz: KST,
          arriveDate: day(14),
          arriveTime: "13:20",
          arriveTz: KST,
        },
      ],
      false,
      [34_000, "KRW"],
    );

    const toOsaka = leg(busanStop, osakaStop);
    option(
      toOsaka,
      "Ferry to Fukuoka + Shinkansen",
      "booked",
      [
        {
          mode: "ferry",
          carrier: "JR Kyushu Jet Ferry",
          number: "Queen Beetle 2",
          fromName: "Busan Port International Terminal",
          fromLat: 35.1219,
          fromLng: 129.0491,
          toName: "Hakata Port",
          toLat: 33.6064,
          toLng: 130.4015,
          departDate: day(19),
          departTime: "10:30",
          departTz: KST,
          arriveDate: day(19),
          arriveTime: "14:10",
          arriveTz: JST,
          bookingRef: "DEMO-QB-901",
        },
        {
          mode: "train",
          carrier: "JR West",
          number: "Nozomi 34",
          fromName: "Hakata",
          fromLat: 33.5897,
          fromLng: 130.4207,
          toName: "Shin-Osaka",
          toLat: 34.7334,
          toLng: 135.5002,
          departDate: day(19),
          departTime: "15:51",
          departTz: JST,
          arriveDate: day(19),
          arriveTime: "18:20",
          arriveTz: JST,
          coach: "Car 12",
          seat: "8E",
          bookingRef: "DEMO-JR-7731",
        },
      ],
      true,
    );
    option(
      toOsaka,
      "Fly PUS → KIX",
      "idea",
      [
        {
          mode: "flight",
          fromName: "Gimhae",
          fromCode: "PUS",
          toName: "Kansai",
          toCode: "KIX",
          departDate: day(19),
          departTime: "11:40",
          departTz: KST,
          arriveDate: day(19),
          arriveTime: "13:10",
          arriveTz: JST,
        },
      ],
      false,
    );

    const toKyoto = leg(osakaStop, kyotoStop);
    option(
      toKyoto,
      "JR Special Rapid",
      "planned",
      [
        {
          mode: "train",
          carrier: "JR West",
          fromName: "Osaka",
          fromLat: 34.7025,
          fromLng: 135.4959,
          toName: "Kyoto",
          toLat: 34.9858,
          toLng: 135.7588,
          departDate: day(26),
          departTime: "11:45",
          departTz: JST,
          arriveDate: day(26),
          arriveTime: "12:14",
          arriveTz: JST,
        },
      ],
      true,
    );

    // On the way to Tokyo a day in Nagoya: the train there is chosen, how to go on is not.
    const toTokyo = leg(kyotoStop, tokyoStop);
    const nagoya = id();
    tx.insert(schema.legStopover)
      .values({ id: nagoya, legId: toTokyo, position: 0, name: "Nagoya", lat: 35.1815, lng: 136.9066 })
      .run();
    option(
      toTokyo,
      "Nozomi to Nagoya",
      "planned",
      [
        {
          mode: "train",
          carrier: "JR Central",
          fromName: "Kyoto",
          fromLat: 34.9858,
          fromLng: 135.7588,
          toName: "Nagoya",
          toLat: 35.1709,
          toLng: 136.8815,
          departDate: day(32),
          departTime: "10:03",
          departTz: JST,
          arriveDate: day(32),
          arriveTime: "10:37",
          arriveTz: JST,
        },
      ],
      true,
    );
    tx.update(schema.legOption)
      .set({ toStopoverId: nagoya })
      .where(eq(schema.legOption.legId, toTokyo))
      .run();

    const home = leg(tokyoStop, null);
    option(
      home,
      "Fly HND → VIE",
      "booked",
      [
        {
          mode: "flight",
          carrier: "Austrian",
          number: "OS 9052",
          fromName: "Haneda",
          fromCode: "HND",
          fromLat: 35.5494,
          fromLng: 139.7798,
          toName: "Vienna",
          toCode: "VIE",
          departDate: day(49),
          departTime: "11:05",
          departTz: JST,
          arriveDate: day(49),
          arriveTime: "17:10",
          arriveTz: HOME,
          bookingRef: "DEMO4M",
        },
      ],
      true,
    );

    // Ideas: [name, local name, category, priority, minutes, lat, lng]
    type IdeaRow = [string, string | null, IdeaCategory, Priority, number, number | null, number | null];
    const ideas: Record<string, string> = {};
    /** Kept with a Destination only without a location: the others show wherever they are near. */
    const addIdeas = (destinationId: string | null, rows: IdeaRow[]) => {
      for (const [name, localName, category, priority, durationMin, lat, lng] of rows) {
        const ideaId = id();
        ideas[name] = ideaId;
        // One spot for all demo Trips, like for everyone's (ADR 0010).
        const spotId = `demo-${name}`;
        tx.insert(schema.spot)
          .values({ id: spotId, name, localName, category, durationMin, lat, lng })
          .onConflictDoNothing()
          .run();
        tx.insert(schema.tripIdea)
          .values({
            id: ideaId,
            tripId,
            spotId,
            destinationId: lat === null ? destinationId : null,
            priority,
          })
          .run();
      }
    };
    addIdeas(seoul, [
      ["Gyeongbokgung Palace", "경복궁", "temple", "must", 150, 37.5796, 126.977],
      ["Bukchon Hanok Village", "북촌한옥마을", "photoSpot", "want", 90, 37.5826, 126.983],
      ["Gwangjang Market", "광장시장", "food", "must", 90, 37.57, 126.9997],
      ["N Seoul Tower", "N서울타워", "viewpoint", "want", 90, 37.5512, 126.9882],
      ["National Museum of Korea", "국립중앙박물관", "museum", "must", 180, 37.5238, 126.9804],
      ["Bukhansan hike", "북한산", "hike", "want", 300, 37.6597, 126.9779],
      ["Try sannakji", "산낙지", "food", "maybe", 60, null, null],
    ]);
    addIdeas(busan, [
      ["Gamcheon Culture Village", "감천문화마을", "photoSpot", "must", 120, 35.0975, 129.0106],
      ["Jagalchi Fish Market", "자갈치시장", "food", "must", 90, 35.0966, 129.0306],
      ["Haeundae Beach", "해운대해수욕장", "beach", "want", 120, 35.1587, 129.1604],
      ["Haedong Yonggungsa", "해동 용궁사", "temple", "want", 90, 35.1884, 129.2233],
      ["Huinnyeoul Culture Village", "흰여울문화마을", "photoSpot", "maybe", 60, 35.0785, 129.0447],
    ]);
    addIdeas(osaka, [
      ["Osaka Castle", "大阪城", "museum", "must", 120, 34.6873, 135.5262],
      ["Dotonbori", "道頓堀", "food", "must", 90, 34.6687, 135.5013],
      ["Kuromon Market", "黒門市場", "food", "want", 60, 34.6654, 135.5066],
      ["Umeda Sky Building", "梅田スカイビル", "viewpoint", "want", 60, 34.7053, 135.4896],
      ["Shinsekai kushikatsu", "新世界", "food", "want", 75, 34.6525, 135.5063],
      ["Teamwork okonomiyaki dinner", "お好み焼き", "food", "must", 90, 34.6684, 135.5032],
    ]);
    // Nara is a Day Trip from Osaka (and near Kyoto), Miyajima on the way from Busan, and nothing
    // on the route is near Sokcho.
    addIdeas(null, [
      ["Todai-ji", "東大寺", "temple", "must", 90, 34.689, 135.8398],
      ["Nara Park deer", "奈良公園", "park", "must", 60, 34.685, 135.843],
      ["Kasuga Taisha", "春日大社", "temple", "want", 60, 34.6812, 135.8484],
      ["Naramachi", "ならまち", "cafe", "maybe", 60, 34.6779, 135.8293],
      ["Himeji Castle", "姫路城", "museum", "want", 150, 34.8394, 134.6939],
      ["Itsukushima Shrine", "厳島神社", "temple", "want", 180, 34.296, 132.3199],
      ["Nagoya Castle", "名古屋城", "museum", "want", 90, 35.1847, 136.8997],
      ["Atsuta Shrine", "熱田神宮", "temple", "maybe", 60, 35.1273, 136.9087],
      ["Ulsanbawi Rock", "울산바위", "hike", "maybe", 240, 38.1977, 128.4703],
      ["Sokcho Fish Market", "속초관광수산시장", "food", "maybe", 60, 38.2043, 128.5899],
    ]);
    addIdeas(kyoto, [
      ["Fushimi Inari Taisha", "伏見稲荷大社", "temple", "must", 150, 34.9671, 135.7727],
      ["Arashiyama Bamboo Grove", "嵐山竹林", "park", "must", 90, 35.017, 135.6713],
      ["Kiyomizu-dera", "清水寺", "temple", "must", 90, 34.9949, 135.785],
      ["Nishiki Market", "錦市場", "food", "want", 60, 35.005, 135.7649],
      ["Philosopher's Path", "哲学の道", "park", "want", 60, 35.0268, 135.7948],
    ]);
    addIdeas(tokyo, [
      ["teamLab Planets", "チームラボプラネッツ", "museum", "must", 120, 35.6491, 139.7898],
      ["Senso-ji", "浅草寺", "temple", "must", 60, 35.7148, 139.7967],
      ["Shibuya Sky", "渋谷スカイ", "viewpoint", "want", 75, 35.6585, 139.7022],
      ["Tsukiji Outer Market", "築地場外市場", "food", "want", 90, 35.6654, 139.7707],
      ["Meiji Jingu", "明治神宮", "temple", "want", 60, 35.6764, 139.6993],
      ["Takao-san hike", "高尾山", "hike", "maybe", 300, 35.6251, 139.2436],
    ]);

    // Opening hours, made up like the rest: days of the week move with today, so that the same Visits
    // always have a problem. The refs are nobody's, or a real place would get these hours too.
    const closedOn = (n: number) => ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"][new Date(day(n)).getUTCDay()];
    const hours: Record<string, string> = {
      "Osaka Castle": "Mo-Su,PH 09:00-18:00",
      "Umeda Sky Building": "Mo-Su,PH 09:30-22:30",
      "Kuromon Market": "Mo-Su,PH 09:00-17:00",
      "Teamwork okonomiyaki dinner": "Mo-Su,PH 11:30-15:00,17:00-23:00",
      "Todai-ji": "Mo-Su,PH 08:00-17:00",
      "Kasuga Taisha": "Mo-Su,PH 07:00-17:00",
      "Kiyomizu-dera": "Mo-Su,PH 06:00-18:00",
      "Nishiki Market": "Mo-Su,PH 10:00-18:00",
      "teamLab Planets": "Mo-Su,PH 10:30-20:00",
      "Senso-ji": "Mo-Su,PH 06:00-17:00",
      "Tsukiji Outer Market": `Mo-Su,PH 05:00-14:00; ${closedOn(35)} off`,
      "Shibuya Sky": `Mo-Su,PH 10:00-22:30; ${closedOn(36)} off`,
    };
    for (const [name, value] of Object.entries(hours)) {
      const ideaId = ideas[name]!;
      const ref = `osm:demo-${name.toLowerCase().replaceAll(" ", "-")}`;
      const { lat, lng } = tx.select().from(schema.idea).where(eq(schema.idea.id, ideaId)).get()!;
      tx.update(schema.spot)
        .set({ placeRef: ref })
        .where(eq(schema.spot.id, `demo-${name}`))
        .run();
      const place: PlaceDetails = {
        ref,
        name,
        address: null,
        location: { lat: lat!, lng: lng! },
        types: [],
        primaryType: null,
        website: null,
        phone: null,
        googleMapsUri: null,
        utcOffsetMinutes: null,
        openingHours: { weekdayDescriptions: value.split("; "), periods: [] },
      };
      const row = { data: place, full: true, fetchedAt: now.toISOString() };
      tx.insert(schema.placeCache)
        .values({ ref, language: "en", ...row })
        .onConflictDoUpdate({ target: [schema.placeCache.ref, schema.placeCache.language], set: row })
        .run();
    }

    // Day Plans. [Idea, extra fields]
    const plan = (n: number, entries: [string, Partial<typeof schema.planEntry.$inferInsert>?][]) =>
      entries.forEach(([name, extra = {}], position) =>
        tx
          .insert(schema.planEntry)
          .values({ id: id(), tripId, date: day(n), position, kind: "visit", ideaId: ideas[name]!, ...extra })
          .run(),
      );
    const done = { status: "done" as const };
    plan(3, [
      ["Gyeongbokgung Palace", done],
      ["Bukchon Hanok Village", done],
      ["Gwangjang Market", done],
    ]);
    plan(4, [
      ["National Museum of Korea", done],
      ["N Seoul Tower", { status: "skipped" }],
    ]);
    plan(15, [
      ["Gamcheon Culture Village", done],
      ["Jagalchi Fish Market", done],
    ]);
    plan(19, [["Dotonbori", { ...done, afterBlock: null }]]);
    tx.insert(schema.planEntry)
      .values({
        id: id(),
        tripId,
        date: day(19),
        position: 1,
        kind: "note",
        note: "Taxi to the port with the luggage; the ferry check-in closes 60 minutes before departure.",
        afterBlock: "checkOut",
      })
      .run();
    plan(20, [
      ["Osaka Castle", done],
      ["Kuromon Market", done],
    ]);
    plan(TODAY, [
      ["Umeda Sky Building", { status: "done" }],
      ["Shinsekai kushikatsu", { durationMin: 60 }],
      ["Teamwork okonomiyaki dinner", { anchorTime: "19:00" }],
    ]);
    plan(22, [["Todai-ji"], ["Nara Park deer"], ["Kasuga Taisha"], ["Naramachi"]]);
    tx.insert(schema.dayPlan)
      .values({ id: id(), tripId, date: day(22), title: "Deer, lanterns and old lanes", startTime: "08:30" })
      .run();
    tx.insert(schema.dayPlan)
      .values({ id: id(), tripId, date: day(27), title: "Fushimi before the crowds", startTime: "06:45" })
      .run();
    plan(27, [["Fushimi Inari Taisha", { anchorTime: "07:30" }], ["Nishiki Market"]]);
    plan(32, [["Nagoya Castle"]]);
    plan(35, [["teamLab Planets", { anchorTime: "10:00" }], ["Tsukiji Outer Market"]]);

    tx.insert(schema.todo)
      .values([
        {
          id: id(),
          tripId,
          title: "Buy teamLab Planets tickets",
          linkType: "idea",
          linkId: ideas["teamLab Planets"],
          dueRelative: { days: 10, before: "day", day: 35 },
        },
        {
          id: id(),
          tripId,
          title: "Get a Suica card",
          linkType: "destination",
          linkId: tokyo,
          doneAt: `${day(19)}T09:00:00Z`,
        },
        {
          id: id(),
          tripId,
          title: "Ask the Kyoto host about the first night",
          linkType: "stop",
          linkId: kyotoStop,
          dueDate: day(23),
        },
      ])
      .run();

    tx.insert(schema.inboxItem)
      .values([
        {
          id: id(),
          tripId,
          url: "https://example.com/osaka-standing-sushi-bar",
          title: "Standing sushi bar near Namba",
          destinationHintId: osaka,
        },
        {
          id: id(),
          tripId,
          text: "Takoyaki stand with the long queue at the north end of Dotonbori",
          destinationHintId: osaka,
        },
        {
          id: id(),
          tripId,
          url: "https://example.com/tokyo-jazz-kissa",
          title: "Jazz kissa in Shimokitazawa",
          destinationHintId: tokyo,
        },
      ])
      .run();

    return { tripId, startDate: day(1), endDate: day(49), today: day(TODAY) };
  });
}
