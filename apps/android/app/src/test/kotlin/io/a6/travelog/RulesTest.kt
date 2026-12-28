package io.a6.travelog

import io.a6.travelog.data.Badge
import io.a6.travelog.data.DayPlan
import io.a6.travelog.data.DaySettings
import io.a6.travelog.data.Destination
import io.a6.travelog.data.DocumentFiles
import io.a6.travelog.data.Entry
import io.a6.travelog.data.EntryConflict
import io.a6.travelog.data.Fit
import io.a6.travelog.data.FoundCity
import io.a6.travelog.data.GeneratedTodo
import io.a6.travelog.data.Idea
import io.a6.travelog.data.NewStop
import io.a6.travelog.data.Overview
import io.a6.travelog.data.Place
import io.a6.travelog.data.PlaceHours
import io.a6.travelog.data.PlanItem
import io.a6.travelog.data.SelectedOption
import io.a6.travelog.data.SignIn
import io.a6.travelog.data.Stop
import io.a6.travelog.data.StopDates
import io.a6.travelog.data.StopStay
import io.a6.travelog.data.Suggestion
import io.a6.travelog.data.Todo
import io.a6.travelog.data.Todos
import io.a6.travelog.data.Travelog
import io.a6.travelog.data.Warning
import io.a6.travelog.data.Write
import io.a6.travelog.rules.Clock
import io.a6.travelog.rules.From
import io.a6.travelog.rules.IdeaFinder
import io.a6.travelog.rules.LatLng
import io.a6.travelog.rules.Shared
import io.a6.travelog.rules.around
import io.a6.travelog.rules.fixesFor
import io.a6.travelog.rules.freeNights
import io.a6.travelog.rules.groupSuggestions
import io.a6.travelog.rules.isClosedOn
import io.a6.travelog.rules.isNewer
import io.a6.travelog.rules.legFix
import io.a6.travelog.rules.minutesOf
import io.a6.travelog.rules.moved
import io.a6.travelog.rules.movedNextTo
import io.a6.travelog.rules.movedStop
import io.a6.travelog.rules.nextUp
import io.a6.travelog.rules.planStop
import io.a6.travelog.rules.rangeText
import io.a6.travelog.rules.searchIdeas
import io.a6.travelog.rules.searchSuggestions
import io.a6.travelog.rules.sharedItem
import io.a6.travelog.rules.shiftProblem
import io.a6.travelog.rules.shownLocalName
import io.a6.travelog.rules.stayFix
import io.a6.travelog.rules.suggestedNights
import io.a6.travelog.rules.textAt
import io.a6.travelog.rules.textOn
import io.a6.travelog.rules.warningFor
import io.a6.travelog.rules.with
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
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

    private fun day(vararg items: PlanItem) =
        DayPlan("2027-01-02", items.toList(), emptyList(), "09:00", DaySettings(null, null))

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
    fun `dragged next to another one, a Visit stays inside the day's frame`() {
        val plan = day(frame("stay:start"), visit("a"), visit("b"), visit("c"), frame("stay:end"))
        assertEquals(listOf("stay:start", "c", "a", "b", "stay:end"), plan.movedNextTo("c", "a", after = false))
        assertEquals(listOf("stay:start", "b", "a", "c", "stay:end"), plan.movedNextTo("a", "b", after = true))
        assertEquals(
            listOf("stay:start", "c", "a", "b", "stay:end"),
            plan.movedNextTo("c", "stay:start", after = false),
        )
        assertEquals(listOf("stay:start", "b", "c", "a", "stay:end"), plan.movedNextTo("a", "stay:end", after = true))
        // Where it is already.
        assertNull(plan.movedNextTo("b", "a", after = true))
        assertNull(plan.movedNextTo("b", "c", after = false))
    }

    @Serializable
    private data class HoursExample(
        val hours: String?,
        val date: String,
        val time: String,
        val now: String,
        val day: String,
    )

    @Serializable
    private data class HoursExamples(
        val hours: Map<String, PlaceHours>,
        val cases: List<HoursExample>,
    )

    @Test
    fun `opening hours read as on the web, today by the clock`() {
        val json = checkNotNull(javaClass.getResource("/hours-now.json")).readText()
        val examples = Json.decodeFromString<HoursExamples>(json)
        for (case in examples.cases) {
            val hours = examples.hours[case.hours]
            assertEquals("$case", case.now, hours.textAt(case.date, Clock(case.date, minutesOf(case.time))))
            assertEquals("$case", case.day, hours.textOn(case.date))
        }
        val usual = examples.hours["usual"]
        assertEquals("Closed", usual.textAt("2027-04-05", Clock("2027-04-04", 600)))
        assertTrue(usual.isClosedOn("2027-04-05"))
        assertFalse(usual.isClosedOn("2027-05-03"))
        assertFalse(null.isClosedOn("2027-04-05"))
    }

    @Test
    fun `new times drop what the server said about the opening hours`() {
        val item = visit("a").copy(hoursProblem = "Closed at 08:00, open 09:00–17:00")
        val old = item.entry!!

        fun after(new: Entry) =
            day(item)
                .with(Write.EditEntry("k", "t", "2027-01-02", old, new))
                .items
                .single()
                .hoursProblem
        assertNull(after(old.copy(anchorTime = "10:00")))
        assertNull(after(old.copy(durationMin = 30)))
        assertEquals(item.hoursProblem, after(old.copy(hopMinutes = 5)))
    }

    @Test
    fun `a Visit outside the opening hours still says that you arrive late`() {
        val item = visit("a").copy(anchor = "08:00", hoursProblem = "Closed at 08:00, open 09:00–17:00")
        val plan = day(item, visit("b")).copy(warnings = listOf(Warning("lateForAnchor", "a", 20.0)))
        assertEquals("Closed at 08:00, open 09:00–17:00 · Arrives 20 min late for 08:00", plan.warningFor(item))
        assertEquals("Arrives 20 min late for 08:00", plan.warningFor(item.copy(hoursProblem = null)))
        assertNull(plan.warningFor(visit("b")))
    }

    @Test
    fun `an edited Visit keeps what is newer on the server`() {
        val old = visit("a").entry!!
        val now = visit("a").copy(entry = old.copy(durationMin = 30))
        val edit = Write.EditEntry("k", "t", "2027-01-02", old, old.copy(anchorTime = "19:00"))
        val item = day(now).with(edit).items.single()
        assertEquals(old.copy(durationMin = 30, anchorTime = "19:00"), item.entry)
        assertEquals("19:00" to "19:00", item.anchor to item.arrive)
    }

    @Test
    fun `a new start of a day leaves an end that is newer on the server`() {
        val now = day().copy(settings = DaySettings(null, "20:00"))
        val write = Write.SetDay("k", "t", now.date, DaySettings(null, null), DaySettings("08:00", null))
        assertEquals(DaySettings("08:00", "20:00"), now.with(write).settings)
        val titled = Write.SetDay("k", "t", now.date, DaySettings(null, null), DaySettings(null, null, "By the sea"))
        assertEquals(DaySettings(null, "20:00", "By the sea"), now.with(titled).settings)
    }

    @Test
    fun `a title waiting to be sent is in the days of its Trip, a new start changes nothing there`() {
        val trip =
            Json.decodeFromString<List<Overview>>(checkNotNull(javaClass.getResource("/trip.json")).readText()).single()
        val date = trip.days.first().date
        val none = DaySettings(null, null)
        val titled = Write.SetDay("k", trip.trip.id, date, none, DaySettings(null, null, "By the sea"))
        assertEquals(listOf("By the sea") + trip.days.drop(1).map { it.title }, trip.with(titled).days.map { it.title })
        assertEquals(trip, trip.with(titled.copy(tripId = "other")))
        assertEquals(trip, trip.with(titled.copy(after = DaySettings("08:00", null))))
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
                Write.AddNote("6", "t", before.date, Entry("note", "Water", "planned", null, null)),
                Write.SetDay("7", "t", before.date, DaySettings(null, null), DaySettings("08:00", null)),
            )
        val once = writes.fold(before, DayPlan::with)
        assertEquals(listOf("stay:start", "new", "note", "stay:end"), once.items.map { it.key })
        for (write in writes) {
            assertEquals(before.with(write), before.with(write).with(write))
        }
    }

    private val example =
        Json.decodeFromString<List<Overview>>(checkNotNull(javaClass.getResource("/trip.json")).readText()).single()

    /** 1–10 January: a (2nd–4th), a free night, b (5th–8th), two free nights. */
    private val route =
        example.copy(
            trip = example.trip.copy(startDate = "2027-01-01", endDate = "2027-01-10"),
            stops =
                listOf("a" to ("02" to "04"), "b" to ("05" to "08")).map { (id, days) ->
                    example.stops.first().copy(
                        id = id,
                        arriveDate = "2027-01-${days.first}",
                        departDate = "2027-01-${days.second}",
                    )
                },
        )

    @Test
    fun `a new Stop uses the free nights first and moves the later Stops only by what is missing`() {
        assertEquals(listOf(1, 1, 2), (0..2).map(route::freeNights))
        assertEquals(listOf(1, 1, 2), (0..2).map(route::suggestedNights))
        val fits = route.planStop(1, 0, 1)
        assertEquals("2027-01-04" to "2027-01-05", fits.arriveDate to fits.departDate)
        assertEquals(emptyList<StopDates>(), fits.later)
        val moves = route.planStop(1, 0, 3)
        assertEquals(listOf(StopDates("b", "2027-01-07", "2027-01-10")), moves.later)
        assertNull(moves.problem)
        // Waiting a night before it costs a night after it.
        assertEquals(3, route.planStop(1, 1, 3).shift)
        assertNull(route.planStop(2, 0, 2).problem)
        assertEquals(
            "That is 1 night more than fit before the Trip ends on Sun 10 Jan. " +
                "Shorten a Stop or move the Trip's end first.",
            route.planStop(2, 0, 3).problem,
        )
        val empty = route.copy(stops = emptyList())
        assertEquals(9, empty.freeNights(0))
        assertEquals(3, empty.suggestedNights(0))
        assertEquals("2027-01-01", empty.planStop(0, 0, 3).arriveDate)
    }

    @Test
    fun `a new Stop is asked for in an order that never overlaps, and doesn't count itself`() {
        val city = FoundCity("Kobe", null, null, "JP", "Japan", null, 34.69, 135.19, "Asia/Tokyo")
        val plan = route.planStop(1, 0, 3)
        val stop = NewStop("new", "kobe", city, 1, 0, 3, plan)
        assertEquals(
            listOf("trips/t/destinations", "trips/t/stops/dates", "trips/t/stops"),
            stop.requests("t", route).map { it.path },
        )
        // It was added, only the answer got lost.
        val there = route.stops[1].copy(id = "new", arriveDate = plan.arriveDate, departDate = plan.departDate)
        val (a, b) = route.stops
        val moved = b.copy(arriveDate = "2027-01-07", departDate = "2027-01-10")
        val after = route.copy(stops = listOf(a, there, moved))
        val again = stop.planIn(after)
        assertEquals(plan.arriveDate to plan.departDate, again.arriveDate to again.departDate)
        assertEquals(0, again.shift)
        // The Destination is there from the first try, and nothing has to move any more.
        val known = route.destinations.first().copy(id = "kobe")
        val half = route.copy(stops = listOf(a, moved), destinations = route.destinations + known)
        assertEquals(listOf("trips/t/stops"), stop.copy(plan = again).requests("t", half).map { it.path })
    }

    @Test
    fun `Stops move no further than the Trip's end and the ends of the route`() {
        assertNull(route.shiftProblem(route.stops[0], 2))
        assertEquals("The Trip ends on Sun 10 Jan", route.shiftProblem(route.stops[0], 3))
        assertEquals(listOf("b", "a"), route.movedStop("a", 1))
        assertNull(route.movedStop("a", -1))
        assertNull(route.movedStop("b", 1))
    }

    /** Kyoto's Stay checks in [from] to [to]; Osaka's Leg to Onomichi leaves a day early. */
    private fun booked(
        from: String,
        to: String,
    ): Overview {
        val stay = StopStay("inn", "Inn", "booked", "2027-04-$from", "2027-04-$to")
        val names = listOf("Osaka", "Onomichi", "Kyoto")
        val leg = example.legs.first { it.selected?.segments?.isNotEmpty() == true }
        val segment =
            leg.selected!!
                .segments
                .first()
                .copy(departDate = "2027-04-17", arriveDate = "2027-04-17")
        return example.copy(
            trip = example.trip.copy(startDate = "2027-04-10", endDate = "2027-04-26"),
            destinations = names.map { example.destinations.first().copy(id = it, name = it) },
            stops =
                names.zip(listOf("10" to "18", "18" to "20", "20" to "25")).mapIndexed { i, (name, days) ->
                    Stop(
                        name,
                        i + 1,
                        name,
                        "2027-04-${days.first}",
                        "2027-04-${days.second}",
                        1,
                        listOf(stay).filter { i == 2 },
                    )
                },
            legs =
                listOf(
                    leg.copy("leg", "Osaka", "Onomichi", selected = SelectedOption(listOf(segment))),
                    leg.copy("out", null, "Osaka"),
                ),
        )
    }

    // The same as fixes.test.ts on the web.
    @Test
    fun `a Stop follows its Stay and says what else changes`() {
        assertNull(booked("20", "25").stayFix("inn"))
        val early = booked("19", "25").stayFix("inn")!!
        assertEquals("Start the Stop on Mon 19 Apr", early.label)
        assertEquals("Onomichi ends a night earlier", early.effect)
        assertEquals("Kyoto now starts on Mon 19 Apr, Onomichi ends a night earlier", early.done)
        assertEquals("""{"stops":[{"id":"Kyoto","arriveDate":"2027-04-19"}]}""", early.request?.body.toString())
        assertEquals("Make the Stop 19 – 26 Apr", booked("19", "26").stayFix("inn")?.label)
        // Past the Trip, or over all of the Stop before.
        assertEquals(
            "Not possible: the Trip ends on Mon 26 Apr. Move its end first",
            booked("20", "28").stayFix("inn")?.effect,
        )
        assertEquals("Not possible: Onomichi would have no nights left", booked("17", "25").stayFix("inn")?.effect)
    }

    @Test
    fun `the Stops around a booked Leg follow it`() {
        val fix = booked("20", "25").legFix("leg")!!
        assertEquals("End Osaka on Sat 17 Apr", fix.label)
        assertEquals("Onomichi starts a night earlier", fix.effect)
        assertNull(booked("20", "25").legFix("out"))
    }

    @Test
    fun `entries on the wrong day - the likely fix comes first`() {
        val trip = booked("20", "25")
        val nara = EntryConflict.Entry("1", "Nara", "visit", listOf("Kyoto"))
        val note = EntryConflict.Entry("2", "Water", "note", emptyList())
        val move = EntryConflict.Move("2027-04-21", "Kyoto")

        fun fixes(
            likely: Boolean,
            vararg entries: EntryConflict.Entry,
        ) = trip.fixesFor(
            GeneratedTodo(
                "entry-date:2027-04-11:x",
                "conflict",
                "",
                GeneratedTodo.Link("day", "2027-04-11"),
                EntryConflict("2027-04-11", entries.toList(), move, EntryConflict.DayTrip("Osaka", likely)),
            ),
        )
        assertEquals(
            listOf("Take all 2 off this day", "Move to Kyoto, Wed 21 Apr", "It's a day trip from Osaka"),
            fixes(false, nara, note).map { it.label },
        )
        assertEquals("The Visit stays as an Idea, notes are deleted", fixes(false, nara, note).first().effect)
        assertEquals("1 Visit and 1 note moved to Wed 21 Apr", fixes(false, nara, note)[1].done)
        assertEquals("It's a day trip from Osaka", fixes(true, nara).first().label)
        assertEquals("Nara taken off Sun 11 Apr", fixes(true, nara).last().done)
    }

    @Test
    fun `waiting changes of a To-do keep what is newer on the server`() {
        val old = Todo("a", "Tickets", "", "2027-01-05", false, dueRelative = JsonPrimitive("5 days before"))
        val edit = Write.EditTodo("k", "t", old, old.copy(due = null, dueRelative = null))
        val now = Todos(listOf(old.copy(title = "Tickets for two", done = true)), emptyList())
        val after = now.with(edit)
        assertEquals(
            old.copy(title = "Tickets for two", done = true, due = null, dueRelative = null),
            after.manual.single(),
        )
        // Deleted and brought back.
        val gone = after.with(Write.RemoveTodo("k", "t", old))
        assertEquals(emptyList<Todo>(), gone.manual)
        val back = Write.AddTodo("k", "t", old)
        assertEquals(listOf(old), gone.with(back).with(back).manual)
    }

    @Test
    fun `Ideas are found without accents, by every word, the name first`() {
        val ideas =
            Json
                .decodeFromString<List<Idea>>(checkNotNull(javaClass.getResource("/ideas.json")).readText())
                .first()
                .let {
                    listOf(
                        it.copy(id = "notes", name = "Dinner", localName = null, notes = "near Café Lantern"),
                        it.copy(id = "name", name = "Lantern Alley Café", localName = null, notes = ""),
                        it.copy(id = "local", name = "Museum", localName = "提灯", notes = ""),
                    )
                }

        fun found(typed: String) = searchIdeas(ideas, typed).map { it.id }
        assertEquals(listOf("name", "notes"), found("cafe  LANTERN"))
        assertEquals(listOf("local"), found("提灯"))
        assertEquals(emptyList<String>(), found("lantern museum"))
    }

    @Test
    fun `now is the time where you are`() {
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
        val spots = around(ideas, listOf(osaka), "2027-01-02", null, listOf(From("Hotel", from)))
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
    fun `a Document's file has a name other apps can show`() {
        assertEquals("Hotel 3 12.pdf", DocumentFiles.fileName("Hotel: 3/12", "pdf"))
        assertEquals("Ticket.PDF", DocumentFiles.fileName("Ticket.PDF", "pdf"))
        assertEquals("etc passwd", DocumentFiles.fileName("../etc/passwd", null))
        assertEquals("Document.jpg", DocumentFiles.fileName("..", "jpg"))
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

    private fun suggestion(
        name: String,
        district: String? = null,
        section: String? = null,
        description: String? = null,
        localName: String? = null,
    ) = Suggestion(
        ref = "wikivoyage:Tokyo#see/$name",
        kind = "see",
        name = name,
        localName = localName,
        category = "temple",
        district = district,
        section = section,
        description = description,
        address = null,
        directions = null,
        hours = null,
        price = null,
        phone = null,
        website = null,
        url = "https://en.wikivoyage.org/wiki/Tokyo",
        lat = null,
        lng = null,
        km = null,
    )

    @Test
    fun `a suggestion is an Idea already by its ref, or its name close by`() {
        val tokyo = Destination("tokyo", "Tokyo", null, false, "ja", 35.68, 139.77, "Asia/Tokyo", 60)

        fun idea(
            name: String,
            at: LatLng? = null,
            ref: String? = null,
            keptWith: String? = null,
            localName: String? = null,
        ) = Idea(
            name,
            keptWith,
            name,
            localName,
            false,
            "temple",
            "want",
            60,
            ref,
            at?.lat,
            at?.lng,
            null,
            "",
            emptyList(),
            null,
        )
        val here = LatLng(35.7148, 139.7967)
        val nowhere = suggestion("Sensō-ji", localName = "浅草寺")
        val temple = nowhere.copy(lat = here.lat, lng = here.lng)

        fun known(
            suggestion: Suggestion,
            idea: Idea,
        ) = IdeaFinder(listOf(idea("Ueno Park", here), idea), tokyo).find(suggestion) == idea
        assertTrue(known(temple, idea("My temple", ref = temple.ref)))
        assertTrue(known(temple, idea("Senso-ji Temple", here, ref = "osm:W1")))
        assertTrue(known(temple, idea("The big one", LatLng(35.7101, 139.7967), localName = "浅草寺")))
        assertFalse(known(temple, idea("Sensō-ji", LatLng(35.65, 139.7967))))
        // Without a spot only in the same city, and not another district's branch.
        assertTrue(known(nowhere, idea("Sensoji", here)))
        assertTrue(known(nowhere, idea("Sensoji", keptWith = "tokyo")))
        assertFalse(known(nowhere, idea("Sensoji", LatLng(31.23, 121.47))))
        assertFalse(known(nowhere, idea("Sensoji", keptWith = "shanghai")))
        val inAsakusa = nowhere.copy(ref = "wikivoyage:Tokyo/Asakusa#see/Sensō-ji")
        assertFalse(known(inAsakusa, idea("Sensoji", ref = "wikivoyage:Tokyo/Ueno#see/Sensoji", keptWith = "tokyo")))
        assertTrue(known(inAsakusa, idea("Sensoji", ref = "wikivoyage:Tokyo#see/Sensoji", keptWith = "tokyo")))
        // Letters written another way, as on the web.
        for ((one, other) in listOf("ＳＨＩＢＵＹＡ ＳＫＹ" to "Shibuya Sky", "ｶﾞﾝﾀﾞﾑ" to "ガンダム", "Strøget" to "Stroget")) {
            assertTrue(known(suggestion(one), idea(other, keptWith = "tokyo")))
        }
    }

    @Test
    fun `suggestions are found by words in any order, names first`() {
        val list =
            listOf(
                suggestion("Kappabashi", description = "Kitchen street near Sensō-ji temple"),
                suggestion("Sensō-ji", district = "Asakusa", localName = "浅草寺"),
            )

        fun names(typed: String) = searchSuggestions(list, typed).map { it.name }
        assertEquals(listOf("Sensō-ji", "Kappabashi"), names("senso"))
        assertEquals(listOf("Sensō-ji"), names("asakusa senso"))
        assertEquals(listOf("Sensō-ji"), names("浅草"))
        assertEquals(emptyList<String>(), names("castle"))
    }

    @Test
    fun `suggestions stand by district in a big city, else by heading`() {
        fun titles(vararg list: Suggestion) = groupSuggestions(list.toList(), "Tokyo").map { it.title to it.list.size }
        val museum = suggestion("A", section = "Museums")
        assertEquals(listOf("Museums" to 2, null to 1), titles(museum, suggestion("B"), museum))
        assertEquals(listOf("Tokyo" to 1, "Ueno" to 1), titles(museum, suggestion("C", district = "Ueno")))
    }

    @Test
    fun `app and server know when one is too old for the other`() {
        fun fit(api: String) = Travelog.fitOf("""{"ok":true,"version":"dev","revision":""$api}""")
        assertEquals(Fit.OK, fit(""","api":{"current":2,"oldest":1}"""))
        assertEquals(Fit.OK, fit(""","api":{"current":7,"oldest":1}"""))
        assertEquals(Fit.UPDATE_APP, fit(""","api":{"current":7,"oldest":3}"""))
        assertEquals(Fit.UPDATE_SERVER, fit(""","api":{"current":1,"oldest":1}"""))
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
