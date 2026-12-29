package io.a6.travelog

import io.a6.travelog.data.Badge
import io.a6.travelog.data.City
import io.a6.travelog.data.DayPlan
import io.a6.travelog.data.DaySettings
import io.a6.travelog.data.Destination
import io.a6.travelog.data.Entry
import io.a6.travelog.data.Hop
import io.a6.travelog.data.Idea
import io.a6.travelog.data.Overview
import io.a6.travelog.data.Place
import io.a6.travelog.data.PlanItem
import io.a6.travelog.data.Stopover
import io.a6.travelog.data.Write
import io.a6.travelog.rules.From
import io.a6.travelog.rules.LatLng
import io.a6.travelog.rules.MapArea
import io.a6.travelog.rules.around
import io.a6.travelog.rules.gaps
import io.a6.travelog.rules.minutesOf
import io.a6.travelog.rules.on
import io.a6.travelog.rules.placedAfter
import io.a6.travelog.rules.positionAt
import io.a6.travelog.rules.sectionsOf
import io.a6.travelog.rules.stopoversOn
import io.a6.travelog.rules.stopsAround
import io.a6.travelog.rules.textOf
import io.a6.travelog.rules.with
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What a day has room for and what is near it, with the cases of the web's gaps, nearby and ideaAreas tests. */
class DaysTest {
    /** [hop] is the way to it. */
    private fun item(
        key: String,
        kind: String,
        arrive: String,
        leave: String,
        hop: Int? = null,
        anchor: String? = null,
        entry: Entry? = null,
    ) = PlanItem(
        key = key,
        kind = kind,
        arrive = arrive,
        leaveMinutes = minutesOf(leave),
        hop = hop?.let { Hop("walk", it, null, "estimate") },
        anchor = anchor,
        entry = entry,
        arriveMinutes = minutesOf(arrive),
    )

    private fun visit(
        key: String,
        arrive: String,
        leave: String,
        hop: Int = 0,
        status: String = "planned",
        lat: Double? = 39.9,
    ) = item(key, "visit", arrive, leave, hop, entry = Entry(key, null, status, null, place(key, lat)))

    private fun place(
        id: String,
        lat: Double?,
    ) = Place(id, null, id, null, false, "sight", "want", 60, null, lat, 116.4, null, "", emptyList())

    private fun day(vararg items: PlanItem) =
        DayPlan("2027-01-02", items.toList(), emptyList(), "09:00", DaySettings(null, null))

    private fun found(vararg items: PlanItem) =
        day(*items).gaps().map { (key, gap) -> Triple(key, gap.minutes, gap.from) }

    @Test
    fun `an hour or more between two Visits is free, without the way there`() {
        assertEquals(
            listOf(Triple("palace", 64, 13 * 60), Triple("park", 155, 16 * 60 + 30)),
            found(
                visit("palace", "08:30", "13:00"),
                visit("park", "14:30", "16:30", 26),
                visit("duck", "19:30", "21:00", 25),
            ),
        )
        assertEquals(emptyList<Any>(), found(visit("a", "09:00", "10:00"), visit("b", "11:20", "20:00", 21)))
    }

    @Test
    fun `so is the rest of a day that ends before the evening`() {
        val last = visit("market", "15:00", "18:30")
        val rest = listOf(Triple("market", null, 18 * 60 + 30))
        assertEquals(rest, found(last))
        assertEquals(rest, found(last, item("stay:end", "stay", "18:50", "18:50")))
        assertEquals(emptyList<Any>(), found(visit("late", "15:00", "19:00")))
    }

    @Test
    fun `what takes no time leaves it free, and what isn't worked out yet says nothing`() {
        val first = visit("a", "10:00", "11:00")
        val next = visit("b", "15:00", "20:00")

        fun note(anchor: String?) =
            (anchor ?: "11:00").let {
                item("n", "note", it, it, anchor = anchor, entry = Entry("n", "Water", "planned", null, null))
            }
        val free = listOf(Triple("a", 240, 11 * 60))
        assertEquals(free, found(first, visit("s", "11:10", "11:10", 10, "skipped"), next))
        assertEquals(free, found(first, note(null), next))
        assertEquals(emptyList<Any>(), found(first, note("11:30"), next))
        assertEquals(emptyList<Any>(), found(visit("a", "10:00", "11:00", lat = null), next))
        assertEquals(emptyList<Any>(), found(first, next.copy(arriveMinutes = null)))
        val train = item("train", "segment", "15:00", "17:00", 30, anchor = "15:00")
        assertEquals(listOf(Triple("a", 210, 11 * 60)), found(first, train))
    }

    @Test
    fun `what fills a gap goes right after the Visit before it`() {
        val plan = day(visit("a", "09:00", "10:00"), visit("b", "11:00", "12:00"), visit("new", "13:00", "14:00"))
        assertEquals(listOf("a", "new", "b"), plan.placedAfter("new", "a"))
        assertEquals(listOf("a", "x", "b", "new"), plan.placedAfter("x", "a"))
        assertNull(plan.placedAfter("new", "gone"))
    }

    private fun idea(
        name: String,
        lat: Double? = null,
        lng: Double? = null,
        city: String? = null,
        priority: String = "want",
        visits: List<Badge> = emptyList(),
    ) = Idea(
        id = name,
        destinationId = null,
        name = name,
        localName = null,
        localNameHidden = false,
        category = "sight",
        priority = priority,
        durationMin = 60,
        placeRef = null,
        lat = lat,
        lng = lng,
        address = null,
        notes = "",
        links = emptyList(),
        city = city?.let { City("zh-CN", it, lat, lng) },
        visits = visits,
    )

    private fun destination(
        name: String,
        lat: Double,
        lng: Double,
        reachKm: Int,
    ) = Destination(name, name, null, false, "zh-CN", lat, lng, "Asia/Shanghai", reachKm)

    @Test
    fun `distances count from the nearest place of the day, and a Stopover brings its Ideas`() {
        val osaka = destination("Osaka", 34.69, 135.50, 60)
        val stay = From("Hotel", LatLng(34.69, 135.50))
        val castle = From("Castle", LatLng(34.70, 135.53), "castle")
        val ideas = listOf(idea("By the hotel", 34.691, 135.50), idea("By the castle", 34.702, 135.53))
        val spots =
            around(ideas + idea("Dome", 34.395, 132.453), listOf(osaka), "2027-01-02", null, listOf(stay, castle))
        assertEquals(listOf(stay, castle), spots.map { it.from })
        assertEquals(listOf(111, 222), spots.map { it.meters?.toInt() })
        val hiroshima = Stopover("Hiroshima", 34.39, 132.45, "2027-01-02")
        val more =
            around(
                ideas + idea("Dome", 34.395, 132.453),
                listOf(osaka),
                "2027-01-02",
                null,
                listOf(stay),
                listOf(hiroshima),
            )
        assertEquals("Dome", more.last().idea.name)
    }

    private val example =
        Json.decodeFromString<List<Overview>>(checkNotNull(javaClass.getResource("/trip.json")).readText()).single()

    private fun trip(reachKm: Int): Overview {
        val cities =
            listOf(
                destination("Beijing", 39.9, 116.4, reachKm),
                destination("Datong", 40.09, 113.3, reachKm),
                destination("Pingyao", 37.2, 112.18, reachKm),
            )
        return example.copy(
            destinations = cities,
            stops = cities.map { example.stops.first().copy(id = "at ${it.name}", destinationId = it.id) },
            legs = emptyList(),
        )
    }

    private val ideas =
        listOf(
            idea("Forbidden City", 39.916, 116.397),
            idea("Mutianyu", 40.43, 116.56),
            idea("Wutai", 38.98, 113.0),
            idea("Terracotta Army", 34.38, 109.27, "Xi'an"),
            idea("Goose Pagoda", 34.38, 109.27, "Xi'an"),
            idea("Eat hotpot"),
        )

    @Test
    fun `Ideas no Stop reaches come first, then what is near one, then the Stops' own`() {
        val trip = trip(130)
        val sections = trip.sectionsOf(ideas)
        assertEquals(listOf("Xi'an"), sections.open.map { it.area.name })
        assertEquals(listOf("Mutianyu", "Wutai"), sections.near.map { it.area.name })
        assertEquals(listOf("60 km from Beijing", "126 km from Datong"), sections.near.map { trip.textOf(it.place) })
        assertEquals(listOf("Beijing"), sections.inStops.map { it.area.name })
        assertEquals(listOf("Eat hotpot"), sections.placeless.map { it.name })
    }

    @Test
    fun `an area becomes a Stop after the one it is near, or between the two it lies between`() {
        val near = trip(130).run { sectionsOf(ideas).near.map { positionAt(it.place) } }
        assertEquals(listOf(1, 2), near)
        val open = trip(50).run { sectionsOf(ideas).open.map { positionAt(it.place) } }
        assertEquals(listOf(2, 3, 1), open)
        val first = trip(50).copy(stops = emptyList())
        assertEquals(
            0,
            first.positionAt(
                first
                    .sectionsOf(ideas)
                    .open
                    .first()
                    .place,
            ),
        )
    }

    @Test
    fun `a list follows the part of the map shown, across the 180th meridian too, with what has no place`() {
        val china = MapArea(30.0, 105.0, 45.0, 120.0)
        assertEquals(ideas, ideas.on(china))
        assertEquals(ideas, ideas.on(null))
        val beijing = MapArea(39.0, 116.0, 41.0, 117.0)
        assertEquals(listOf("Forbidden City", "Mutianyu", "Eat hotpot"), ideas.on(beijing).map { it.name })
        assertTrue(LatLng(-18.0, -178.0) in MapArea(-25.0, 170.0, -10.0, 190.0))
    }

    @Test
    fun `out of both their reach a place between two Stops is on the way`() {
        val trip = trip(50)
        val open = trip.sectionsOf(ideas).open
        assertEquals(listOf("Wutai", "Xi'an", "Mutianyu"), open.map { it.area.name })
        assertEquals("On the way Datong → Pingyao", trip.textOf(open.first().place))
        val empty = trip.copy(stops = emptyList())
        assertNull(
            empty.textOf(
                empty
                    .sectionsOf(ideas)
                    .open
                    .first()
                    .place,
            ),
        )
    }

    @Test
    fun `nothing is on the way of a flight, and an open Leg is one only when all it could be flies`() {
        val trip = trip(50)
        val leg = example.legs.first().copy(fromStopId = "at Datong", toStopId = "at Pingyao")

        fun wutai(
            tentative: Boolean,
            vararg modes: String,
        ) = trip.copy(legs = listOf(leg.copy(modes = modes.toList(), modesTentative = tentative))).let {
            it.textOf(
                it
                    .sectionsOf(listOf(ideas[2]))
                    .open
                    .single()
                    .place,
            )
        }
        assertEquals("On the way Datong → Pingyao", wutai(true, "train", "flight"))
        assertEquals("126 km from Datong", wutai(true, "flight"))
        assertEquals("126 km from Datong", wutai(false, "train", "flight"))
        assertEquals("On the way Datong → Pingyao", wutai(false, "train"))
    }

    @Test
    fun `a day between two Stops is near both`() {
        val (a, b) = trip(50).stops
        val trip =
            trip(50).copy(
                stops =
                    listOf(
                        a.copy(arriveDate = "2027-01-01", departDate = "2027-01-03"),
                        b.copy(arriveDate = "2027-01-05", departDate = "2027-01-06"),
                    ),
            )

        fun near(date: String) = trip.stopsAround(date).map { it.destinationId }
        assertEquals(listOf("Beijing"), near("2027-01-03"))
        assertEquals(listOf("Beijing", "Datong"), near("2027-01-04"))
        assertEquals(emptyList<String>(), near("2027-01-07"))
    }

    @Test
    fun `a day in a new order that waits has no gaps until its times are back`() {
        val plan = day(visit("a", "09:00", "10:00"), visit("b", "14:00", "15:00"), visit("c", "19:00", "20:00"))

        fun gaps(vararg ids: String) =
            plan
                .with(Write.Reorder("k", "t", plan.date, ids.toList()))
                .gaps()
                .keys
                .toList()
        assertEquals(listOf("a", "b"), gaps("a", "b", "c"))
        assertEquals(emptyList<String>(), gaps("b", "a", "c"))
    }

    @Test
    fun `Ideas around no listed city go by the one that matters most`() {
        val lake = listOf(idea("Tea house", 30.1, 100.1), idea("Lake", 30.12, 100.12, priority = "must"))
        for (list in listOf(lake, lake.reversed())) {
            assertEquals(listOf("Lake"), trip(130).sectionsOf(list).open.map { it.area.name })
        }
    }

    @Test
    fun `a Stopover is on the days of its Visits, else on the one set for it`() {
        val leg = example.legs.first()
        val set = Stopover("Himeji", date = "2027-01-02")
        val visited = Stopover("Nara", date = null, visits = listOf(Stopover.There("2027-01-03")))
        val trip = example.copy(legs = listOf(leg.copy(stopovers = listOf(set, visited))))
        assertEquals(listOf(set), trip.stopoversOn("2027-01-02"))
        assertEquals(listOf(visited), trip.stopoversOn("2027-01-03"))
    }
}
