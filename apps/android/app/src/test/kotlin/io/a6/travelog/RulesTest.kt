package io.a6.travelog

import io.a6.travelog.data.Badge
import io.a6.travelog.data.DayPlan
import io.a6.travelog.data.Destination
import io.a6.travelog.data.Entry
import io.a6.travelog.data.Fit
import io.a6.travelog.data.Idea
import io.a6.travelog.data.Overview
import io.a6.travelog.data.Place
import io.a6.travelog.data.PlanItem
import io.a6.travelog.data.SignIn
import io.a6.travelog.data.Travelog
import io.a6.travelog.data.Write
import io.a6.travelog.rules.Clock
import io.a6.travelog.rules.LatLng
import io.a6.travelog.rules.Shared
import io.a6.travelog.rules.around
import io.a6.travelog.rules.isNewer
import io.a6.travelog.rules.moved
import io.a6.travelog.rules.nextUp
import io.a6.travelog.rules.rangeText
import io.a6.travelog.rules.sharedItem
import io.a6.travelog.rules.shownLocalName
import io.a6.travelog.rules.with
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.Instant

class RulesTest {
    private fun place(id: String) =
        Place(id, null, "Place $id", null, false, "sight", "want", 60, null, null, null, null, "", emptyList())

    private fun visit(
        id: String,
        status: String = "planned",
    ) = PlanItem(id, "visit", "10:00", 660, null, null, entry = Entry(id, null, status, null, place("idea-$id")))

    private fun frame(key: String) = PlanItem(key, "stay", "09:00", 540, null, null)

    private fun segment(leaves: Int) = PlanItem("segment:1", "segment", "12:00", leaves, null, "12:00")

    private fun day(vararg items: PlanItem) = DayPlan("2027-01-02", items.toList(), emptyList())

    @Test
    fun `next is the first open Visit after the last one done, and no train that has left`() {
        val plan = day(frame("stay:start"), visit("a"), visit("b", "done"), segment(720), visit("c"))
        assertEquals("segment:1", plan.nextUp(700)?.key)
        assertEquals("c", plan.nextUp(721)?.key)
        assertNull(day(visit("a", "done"), frame("stay:end")).nextUp(0))
    }

    @Test
    fun `a Visit moves past others but not out of the day's frame`() {
        val plan = day(frame("stay:start"), visit("a"), visit("b"), frame("stay:end"))
        assertEquals(listOf("stay:start", "b", "a", "stay:end"), plan.moved("b", -1))
        assertNull(plan.moved("a", -1))
        assertNull(plan.moved("b", 1))
    }

    @Test
    fun `a waiting change on top of the server's answer is the same twice as once`() {
        val before = day(frame("stay:start"), visit("a"), visit("b"), frame("stay:end"))
        val moved = before.items[1].entry!!
        val writes =
            listOf(
                Write.AddVisit("1", "t", before.date, "new", place("x")),
                Write.SetStatus("2", "t", before.date, "a", "A", "done"),
                Write.Reorder("3", "t", before.date, listOf("stay:start", "b", "a", "new", "stay:end")),
                Write.MoveVisit("4", "t", before.date, "2027-01-03", moved),
                Write.RemoveVisit("5", "t", before.date, "b", "B"),
            )
        val once = writes.fold(before, DayPlan::with)
        assertEquals(listOf("stay:start", "new", "stay:end"), once.items.map { it.key })
        for (write in writes) {
            assertEquals(before.with(write), before.with(write).with(write))
        }
    }

    @Test
    fun `now is the time where you are`() {
        val examples = checkNotNull(javaClass.getResource("/trip.json")).readText()
        val example = Json.decodeFromString<List<Overview>>(examples).single()
        val stop = example.stops.first().copy(arriveDate = "2027-01-02", departDate = "2027-01-05")
        val seoul = example.destinations.first().copy(id = stop.destinationId, timeZone = "Asia/Seoul")
        val trip = example.copy(stops = listOf(stop), destinations = listOf(seoul))

        fun nowAt(utc: String) = Clock.now(trip, Instant.parse(utc))
        // The Trip starts when it is the 2nd there, not at home.
        assertEquals(Clock("2027-01-02", 30), nowAt("2027-01-01T15:30:00Z"))
        assertEquals(trip.trip.homeTimeZone, Clock.zoneOf(trip, Instant.parse("2027-01-01T14:30:00Z")))
        assertEquals(Clock("2020-01-01", 13 * 60), Clock.at(Instant.parse("2020-01-01T12:00:00Z"), "Europe/Vienna"))
    }

    @Test
    fun `around you lists what is open by distance, then what is done, without the day itself`() {
        val osaka = Destination("osaka", "Osaka", null, false, "ja", 34.69, 135.50, "Asia/Tokyo", 60)

        fun idea(
            id: String,
            lat: Double?,
            vararg visits: Badge,
            keptWith: String? = null,
        ) = Idea(
            id,
            keptWith,
            id,
            null,
            false,
            "food",
            "want",
            60,
            null,
            lat,
            135.50,
            null,
            "",
            emptyList(),
            null,
            visits.toList(),
        )
        val ideas =
            listOf(
                idea("done", 34.690, Badge("1", "2027-01-01", "done")),
                idea("far", 34.75),
                idea("near", 34.70, Badge("2", "2027-01-05", "planned")),
                idea("today", 34.70, Badge("3", "2027-01-02", "planned")),
                idea("tokyo", 35.68),
                idea("no place", null, keptWith = "osaka"),
            )
        val from = LatLng(34.69, 135.50)
        val spots = around(ideas, listOf(osaka), "2027-01-02", null, from)
        assertEquals(listOf("near", "far", "no place", "done"), spots.map { it.idea.id })
        assertEquals("2027-01-05", spots.first().planned?.date)
        assertEquals("2027-01-01", spots.last().done)
    }

    @Test
    fun `a share is taken apart into link, title and words`() {
        assertEquals(
            Shared("https://example.com/a", "Ramen", "Look at this"),
            sharedItem("Ramen", "Look at this https://example.com/a."),
        )
        assertEquals(Shared(null, null, "just words"), sharedItem(" ", "just words"))
        assertNull(sharedItem(null, "  "))
    }

    @Test
    fun `local names show only in the Trip's languages`() {
        assertEquals("大阪", shownLocalName("大阪", false, "ja-JP", listOf("ja")))
        assertNull(shownLocalName("서울", false, "ko", listOf("ja")))
        assertNull(shownLocalName("臺北", false, "zh-TW", listOf("zh")))
        assertNull(shownLocalName("大阪", true, "ja", listOf("ja")))
    }

    @Test
    fun `date ranges name a month once`() {
        assertEquals("19 – 26 Apr", rangeText("2027-04-19", "2027-04-26"))
        assertEquals("28 Apr – 3 May", rangeText("2027-04-28", "2027-05-03"))
    }

    @Test
    fun `the address of the server may be typed or pasted`() {
        assertEquals("https://travelog.example.com", SignIn.serverOf(" Travelog.example.com/trips ", false))
        assertEquals("https://example.com:8443", SignIn.serverOf("https://example.com:8443", false))
        assertNull(SignIn.serverOf("http://example.com", false))
        assertEquals("http://localhost:3190", SignIn.serverOf("http://localhost:3190/", true))
        assertNull(SignIn.serverOf("not an address", false))
        // The example of RFC 7636.
        assertEquals(
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
            SignIn.challengeOf("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
        )
    }

    @Test
    fun `app and server know when one is too old for the other`() {
        fun fit(api: String) = Travelog.fitOf("""{"ok":true,"version":"dev","revision":""$api}""")
        assertEquals(Fit.OK, fit(""","api":{"current":1,"oldest":1}"""))
        assertEquals(Fit.OK, fit(""","api":{"current":7,"oldest":1}"""))
        assertEquals(Fit.UPDATE_APP, fit(""","api":{"current":7,"oldest":2}"""))
        assertEquals(Fit.UPDATE_SERVER, fit(""))
        assertNull(Travelog.fitOf("<html>"))
    }

    @Test
    fun `an update is only what comes after the installed release`() {
        assertEquals(true, isNewer("2026.12.10", "2026.12.9"))
        assertEquals(true, isNewer("2027.1.0", "2026.12.9"))
        assertEquals(false, isNewer("2026.12.9", "2026.12.9"))
        assertEquals(false, isNewer("2026.9.9", "2026.12.0"))
        assertEquals(false, isNewer("2026.12.1", "dev"))
    }
}
