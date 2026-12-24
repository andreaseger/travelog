package io.a6.travelog

import io.a6.travelog.data.AppUpdate
import io.a6.travelog.data.DayPlan
import io.a6.travelog.data.Entry
import io.a6.travelog.data.Idea
import io.a6.travelog.data.InboxItem
import io.a6.travelog.data.NewTrip
import io.a6.travelog.data.Outbox
import io.a6.travelog.data.Overview
import io.a6.travelog.data.StopDetail
import io.a6.travelog.data.Todos
import io.a6.travelog.data.TripSummary
import io.a6.travelog.data.Write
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
    ) {
        val examples = strict.parseToJsonElement(fixture(name)) as JsonArray
        val read = strict.decodeFromJsonElement(ListSerializer(of), examples)
        // Every field a model has is in the examples, so the server's test watches it.
        assertEquals(paths(examples), paths(strict.encodeToJsonElement(ListSerializer(of), read)))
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
        check("inbox", InboxItem.serializer())
        check("todos", Todos.serializer())
        check("stop", StopDetail.serializer())
        check("day", DayPlan.serializer())
        check("update", AppUpdate.serializer())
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
            )
        val newTrip = NewTrip("{newTrip}", "Taiwan", "2027-03-01", "2027-03-14")
        val sent =
            (writes.map { it.request } + newTrip.request).map { request ->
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

    @Test
    fun `one change that can't be read doesn't take the others with it`() {
        assertNull(Outbox.readOne(strict.parseToJsonElement("""{"write":{"type":"from the future"}}""")))
    }
}
