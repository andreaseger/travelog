package io.a6.travelog

import io.a6.travelog.data.AppUpdate
import io.a6.travelog.data.DayPlan
import io.a6.travelog.data.DaySettings
import io.a6.travelog.data.Documents
import io.a6.travelog.data.Entry
import io.a6.travelog.data.FoundCities
import io.a6.travelog.data.FoundCity
import io.a6.travelog.data.FoundLines
import io.a6.travelog.data.FoundPlaces
import io.a6.travelog.data.FoundSuggestions
import io.a6.travelog.data.HiddenIdea
import io.a6.travelog.data.Idea
import io.a6.travelog.data.IdeaFields
import io.a6.travelog.data.IdeaSource
import io.a6.travelog.data.InboxItem
import io.a6.travelog.data.KeptWith
import io.a6.travelog.data.KnownPlaces
import io.a6.travelog.data.NewTrip
import io.a6.travelog.data.Outbox
import io.a6.travelog.data.Overview
import io.a6.travelog.data.Own
import io.a6.travelog.data.Picture
import io.a6.travelog.data.Place
import io.a6.travelog.data.PlaceDetails
import io.a6.travelog.data.Plan
import io.a6.travelog.data.RouteChanged
import io.a6.travelog.data.ServerConfig
import io.a6.travelog.data.SharedIdea
import io.a6.travelog.data.StopDates
import io.a6.travelog.data.StopDetail
import io.a6.travelog.data.StopEnds
import io.a6.travelog.data.Todo
import io.a6.travelog.data.Todos
import io.a6.travelog.data.TripSummary
import io.a6.travelog.data.Write
import io.a6.travelog.data.WriteRequest
import kotlinx.serialization.KSerializer
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The app's half of the contract with the server; the other is apps/server/test/android-api.test.ts. */
class ContractTest {
    // Strict, unlike the app: a field in the examples that no model reads would hold the server to it for nothing.
    private val strict = Json { encodeDefaults = true }

    private fun fixture(name: String) = checkNotNull(javaClass.getResource("/$name.json")).readText()

    private fun <T> check(
        name: String,
        of: KSerializer<T>,
        without: String? = null,
    ) {
        val examples = strict.parseToJsonElement(fixture(name)) as JsonArray
        val read = strict.decodeFromJsonElement(ListSerializer(of), examples)
        // Every field a model has is in the examples, so the server's test watches it.
        assertEquals(
            paths(examples),
            paths(strict.encodeToJsonElement(ListSerializer(of), read)) - setOfNotNull(without),
        )
    }

    private fun paths(
        value: JsonElement,
        path: String = "",
    ): Set<String> =
        when (value) {
            is JsonArray -> value.flatMapTo(mutableSetOf(path)) { paths(it, "$path[]") }
            is JsonObject -> value.entries.flatMapTo(mutableSetOf(path)) { (key, item) -> paths(item, "$path.$key") }
            else -> setOf(path)
        }

    @Test
    fun `reads every answer`() {
        check("trips", TripSummary.serializer())
        check("trip", Overview.serializer())
        check("ideas", Idea.serializer())
        check("idea", Idea.serializer(), without = "[].visits")
        check("all-ideas", SharedIdea.serializer())
        check("hidden-ideas", HiddenIdea.serializer())
        check("inbox", InboxItem.serializer())
        check("documents", Documents.serializer())
        check("todos", Todos.serializer())
        check("stop", StopDetail.serializer())
        check("day", DayPlan.serializer())
        check("update", AppUpdate.serializer())
        check("places", FoundPlaces.serializer())
        // Only a city that was looked up has it.
        check("cities", FoundCities.serializer(), without = "[].cities[].placeRef")
        check("city", FoundCity.serializer())
        check("config", ServerConfig.serializer())
        check("suggestions", FoundSuggestions.serializer())
        check("lines", FoundLines.serializer())
        check("place", PlaceDetails.serializer())
        check("pictures", Picture.serializer())
        strict.decodeFromString<List<KnownPlaces>>(fixture("known")).flatMap { it.places }.forEach {
            strict.decodeFromJsonElement(PlaceDetails.serializer(), it)
        }
        check("changed", RouteChanged.serializer())
    }

    @Test
    fun `sends every change as the server takes it`() {
        val idea =
            strict
                .decodeFromString<List<Idea>>(fixture("ideas"))
                .first()
                .place
                .copy(id = "{idea}")
        val entry = Entry("{entry}", null, "planned", null, idea)
        val item = InboxItem("{item}", "https://example.com/ramen", "Ramen", null, "{destination}")
        val writes =
            listOf(
                Write.AddVisit("k", "{trip}", "{date}", "{entry}", idea),
                Write.SetStatus("k", "{trip}", "{date}", "{entry}", "Ramen", "done"),
                Write.Reorder("k", "{trip}", "{date}", listOf("{entry}")),
                Write.MoveVisit("k", "{trip}", "{date}", "{other}", entry),
                Write.RemoveVisit("k", "{trip}", "{other}", "{entry}", "Ramen"),
                Write.AddToInbox("k", "{trip}", item),
                Write.TickTodo("k", "{trip}", "{todo}", "Tickets", true),
            ) + dayWrites(idea) + todoWrites()
        val newTrip = NewTrip("{newTrip}", "Taiwan", "2027-03-01", "2027-03-14")
        val planned = planning() + fixes() + sharing() + pictures()
        val sent =
            (writes.map { it.request } + newTrip.request + planned).map { request ->
                buildJsonObject {
                    put("method", request.method)
                    put("path", request.path)
                    put("body", request.body ?: JsonNull)
                }
            }
        assertEquals(strict.parseToJsonElement(fixture("writes")), JsonArray(sent))
        // An outbox kept by an earlier version. A new field of a model in it needs a default, or an update of
        // the app sets the changes on the phone aside. Add changes to outbox.json, never alter them.
        val kept = strict.parseToJsonElement(fixture("outbox")) as JsonArray
        assertEquals(writes, kept.map { checkNotNull(Outbox.readOne(it)).write })
    }

    private fun dayWrites(idea: Place): List<Write> {
        val visit = Entry("{entry}", null, "done", 45, idea, "19:00", "taxi", 10, "{destination}", 250000, "JPY")
        val again = visit.copy(id = "{again}", status = "planned")
        val note = Entry("{note}", "Buy water", "planned", null, null)
        return listOf(
            Write.AddVisit("k", "{trip}", "{date}", "{again}", idea, like = visit),
            Write.AddNote("k", "{trip}", "{date}", note),
            Write.EditEntry(
                "k",
                "{trip}",
                "{date}",
                note,
                note.copy(note = "Buy water and fruit", anchorTime = "08:30"),
            ),
            Write.EditEntry(
                "k",
                "{trip}",
                "{date}",
                again,
                again.copy(anchorTime = null, durationMin = null, hopMode = "walk", hopMinutes = null),
            ),
            Write.SetDay("k", "{trip}", "{date}", DaySettings(null, "21:00"), DaySettings("08:00", "21:00")),
            Write.SetDay("k", "{trip}", "{date}", DaySettings(null, null), DaySettings(null, null, "Old town on foot")),
        )
    }

    private fun todoWrites(): List<Write> {
        val due = strict.parseToJsonElement("""{"days":10,"before":"trip_start"}""")
        val old = Todo("{newTodo}", "Rail Pass", "", "2026-11-20", false, "destination", "{destination}", null, due)
        val new = old.copy(title = "Buy the Rail Pass", due = "2026-11-01", dueDate = "2026-11-01", dueRelative = null)
        val plain = Todo("{otherTodo}", "Suica", "At the airport", "2026-12-01", false, dueDate = "2026-12-01")
        return listOf(
            Write.AddTodo("k", "{trip}", old),
            Write.EditTodo("k", "{trip}", old, new),
            Write.EditTodo("k", "{trip}", old, old.copy(notes = "At the station", due = null, dueRelative = null)),
            Write.AddTodo("k", "{trip}", plain),
            Write.RemoveTodo("k", "{trip}", plain),
        )
    }

    private fun fixes(): List<WriteRequest> =
        listOf(
            Plan.setStopEnds("{newTrip}", listOf(StopEnds("{stop}", departDate = "2027-03-05"))),
            Plan.deleteLeg("{newTrip}", "{oldLeg}"),
            Plan.createLeg("{newTrip}", "{leg}", null, "{stop}"),
            Plan.acceptDayTrip("{trip}", listOf("{again}"), "{destination}"),
            Plan.moveEntries("{trip}", listOf("{note}"), "{other}"),
            Plan.removeEntries("{trip}", listOf("{extra}")),
            Plan.setTripNotes("{newTrip}", "## Money\nCash for markets"),
        )

    private fun sharing(): List<WriteRequest> =
        listOf(
            Plan.updateIdea("{trip}", "{linkIdea}", IdeaFields(own = Own("At night", 30))),
            Plan.updateIdea("{trip}", "{placeIdea}", IdeaFields(own = Own())),
            Plan.hideIdea("{trip}", "{linkIdea}"),
            Plan.showIdea("{trip}", "{linkIdea}"),
            Plan.createShared("{sharedIdea}", IdeaSource(name = "Moon festival"), "s"),
            Plan.createShared(
                "{sharedPlace}",
                IdeaSource(url = "https://www.google.com/maps/@35.0116,135.7681,17z"),
                "s",
            ),
            Plan.updateShared("{sharedIdea}", IdeaFields("Moon Festival", "activity", notes = "In autumn")),
            Plan.setSharedPicture("{sharedIdea}", "osaka-canal"),
            Plan.keepApart("{sharedIdea}", "{sharedPlace}"),
            Plan.mergeShared("{sharedPlace}", "{sharedIdea}"),
            Plan.deleteShared("{sharedPlace}"),
        )

    private fun pictures(): List<WriteRequest> =
        listOf(
            Plan.setTripPicture("{trip}", "osaka-canal"),
            Plan.setDestinationPicture("{trip}", "{destination}", "osaka-castle"),
            Plan.setDayPicture("{trip}", "{date}", "kyoto-gates"),
            Plan.setIdeaPicture("{trip}", "{idea}", "seoul-palace"),
            Plan.setDayPicture("{trip}", "{date}", null),
        )

    private fun planning(): List<WriteRequest> {
        val taipei =
            FoundCity("Taipei", "臺北", "zh-Hant", "TW", "Taiwan", null, 25.04776, 121.53185, "Asia/Taipei")
        val stop = StopDates("{stop}", "2027-03-01", "2027-03-04")
        val other = StopDates("{otherStop}", "2027-03-01", "2027-03-03")
        val moved = StopDates("{stop}", "2027-03-03", "2027-03-06")
        val osaka = KeptWith("{destination}")
        return listOf(
            Plan.createIdea(
                "{trip}",
                "{placeIdea}",
                IdeaSource(ref = "google:e2e-lantern-cafe"),
                "s",
                IdeaFields(priority = "must"),
            ),
            Plan.createIdea(
                "{trip}",
                "{linkIdea}",
                IdeaSource(url = "https://www.google.com/maps/@34.6679,135.5023,17z"),
                "s",
                IdeaFields("Lanterns", "bar", notes = "In the evening"),
            ),
            Plan.createIdea(
                "{trip}",
                "{newIdea}",
                IdeaSource(name = "Try sannakji"),
                "s",
                IdeaFields(keptWith = osaka),
            ),
            Plan.createIdea(
                "{trip}",
                "{guideIdea}",
                IdeaSource(ref = "wikivoyage:Osaka#see/Moon Bridge"),
                fields = IdeaFields(keptWith = osaka),
            ),
            Plan.updateIdea(
                "{trip}",
                "{newIdea}",
                IdeaFields(category = "food", notes = "Live octopus", keptWith = KeptWith(null)),
            ),
            Plan.takeBackIdea("{trip}", "{newIdea}"),
            Plan.convertInbox("{trip}", "{item}", "{inboxIdea}", IdeaFields("Ramen", "food", "want", "", osaka)),
            Plan.deleteInbox("{trip}", "{item}"),
            Plan.createDestination("{newTrip}", "{newDestination}", taipei),
            Plan.createStop("{newTrip}", stop, "{newDestination}", 0),
            Plan.setStopDates("{newTrip}", listOf(moved)),
            Plan.createStop("{newTrip}", other, "{newDestination}", 0),
            Plan.resizeStop("{newTrip}", "{otherStop}", 3, shift = true),
            Plan.resizeStop("{newTrip}", "{otherStop}", 4, shift = false),
            Plan.orderStops("{newTrip}", listOf("{stop}", "{otherStop}")),
            Plan.undo("{newTrip}", listOf("{undo}")),
            Plan.orderStops("{newTrip}", listOf("{stop}", "{otherStop}")),
            Plan.setTripDates("{newTrip}", "2027-03-02", "2027-03-15", moveEverything = true),
            Plan.setTripDates("{newTrip}", "2027-03-02", "2027-03-16"),
            Plan.setTripDates("{newTrip}", "2027-03-02", "2027-03-16", name = "Taiwan!"),
            Plan.deleteStop("{newTrip}", "{otherStop}"),
        )
    }

    @Test
    fun `one change that can't be read doesn't take the others with it`() {
        assertNull(Outbox.readOne(strict.parseToJsonElement("""{"write":{"type":"from the future"}}""")))
    }
}
