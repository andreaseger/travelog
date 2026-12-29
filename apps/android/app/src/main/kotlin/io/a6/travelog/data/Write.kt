package io.a6.travelog.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import java.util.UUID

class WriteRequest(
    val method: String,
    val path: String,
    val body: JsonElement? = null,
    /**
     * The server does what it gets twice with the same key only once, and also says no again. So the key is only
     * for sending the same again by itself; a [Write] has its own.
     */
    val key: String = UUID.randomUUID().toString(),
)

/**
 * A change made on the phone. It waits in the [Outbox] until the server has it, and until then the screens
 * show what the server last said with these changes on top (rules/Pending.kt). So offline and online are the
 * same, and there is nothing to roll back.
 *
 * Sending one twice does no harm: the server knows it by its [key].
 */
@Serializable
sealed interface Write {
    val key: String
    val tripId: String

    /** In words, for the list of what is waiting. */
    val words: String
    val request: WriteRequest

    /** What was typed, where [words] don't have all of it: to copy it when the server doesn't take it. */
    val typed: String? get() = null

    /** What the server says differently afterwards. */
    val touches: List<String>

    @Serializable
    @SerialName("status")
    data class SetStatus(
        override val key: String,
        override val tripId: String,
        val date: String,
        val entryId: String,
        val name: String,
        val status: String,
    ) : Write {
        override val words get() = "$name: ${if (status == "planned") "not done" else status}"
        override val request
            get() =
                WriteRequest(
                    "PATCH",
                    "trips/$tripId/entries/$entryId",
                    buildJsonObject { put("status", status) },
                )
        override val touches get() = listOf(Paths.day(tripId, date), Paths.ideas(tripId))
    }

    @Serializable
    @SerialName("order")
    data class Reorder(
        override val key: String,
        override val tripId: String,
        val date: String,
        /** Every key of the day. */
        val ids: List<String>,
    ) : Write {
        override val words get() = "New order on $date"
        override val request
            get() =
                WriteRequest(
                    "PUT",
                    "trips/$tripId/days/$date/order",
                    buildJsonObject { putJsonArray("ids") { ids.forEach { add(JsonPrimitive(it)) } } },
                )
        override val touches get() = listOf(Paths.day(tripId, date))
    }

    @Serializable
    @SerialName("move")
    data class MoveVisit(
        override val key: String,
        override val tripId: String,
        val from: String,
        val to: String,
        val entry: Entry,
    ) : Write {
        override val words get() = "${entry.idea?.name ?: "Note"} moved to $to"
        override val request
            get() =
                WriteRequest("POST", "trips/$tripId/entries/${entry.id}/move", buildJsonObject { put("date", to) })
        override val touches
            get() =
                listOf(Paths.day(tripId, from), Paths.day(tripId, to), Paths.ideas(tripId), Paths.trip(tripId))
    }

    @Serializable
    @SerialName("add")
    data class AddVisit(
        override val key: String,
        override val tripId: String,
        val date: String,
        val entryId: String,
        val idea: Place,
        /** The Visit it brings back, for its times. */
        val like: Entry? = null,
    ) : Write {
        val entry
            get() =
                like?.copy(id = entryId, status = "planned", idea = idea)
                    ?: Entry(entryId, null, "planned", null, idea)

        override val words get() = "${idea.name} added to $date"
        override val request
            get() =
                WriteRequest(
                    "POST",
                    "trips/$tripId/days/$date/entries",
                    buildJsonObject {
                        put("kind", "visit")
                        put("id", entryId)
                        put("ideaId", idea.id)
                        putChanges(Entry(entryId, null, "planned", null, idea), entry)
                        like?.dayTripFromId?.let { put("dayTripFromId", it) }
                    },
                )
        override val touches get() = listOf(Paths.day(tripId, date), Paths.ideas(tripId), Paths.trip(tripId))
    }

    @Serializable
    @SerialName("note")
    data class AddNote(
        override val key: String,
        override val tripId: String,
        val date: String,
        val entry: Entry,
    ) : Write {
        override val words get() = "Note on $date: ${entry.note}"
        override val request
            get() =
                WriteRequest(
                    "POST",
                    "trips/$tripId/days/$date/entries",
                    buildJsonObject {
                        put("kind", "note")
                        put("id", entry.id)
                        putChanges(Entry(entry.id, null, "planned", null, null), entry)
                    },
                )
        override val touches get() = listOf(Paths.day(tripId, date))
    }

    /** New times, way or words of a Visit or note: only what is different [after] from [before] is sent. */
    @Serializable
    @SerialName("entry")
    data class EditEntry(
        override val key: String,
        override val tripId: String,
        val date: String,
        val before: Entry,
        val after: Entry,
    ) : Write {
        override val words
            get() = if (after.idea == null) "Note on $date: ${after.note}" else "${after.idea.name} on $date changed"
        override val request
            get() =
                WriteRequest(
                    "PATCH",
                    "trips/$tripId/entries/${after.id}",
                    buildJsonObject { putChanges(before, after) },
                )
        override val touches get() = listOf(Paths.day(tripId, date))
    }

    /** Only what is different [after] from [before] is sent. */
    @Serializable
    @SerialName("day")
    data class SetDay(
        override val key: String,
        override val tripId: String,
        val date: String,
        val before: DaySettings,
        val after: DaySettings,
    ) : Write {
        private val isRetitled get() = after.title != before.title
        override val words
            get() =
                when {
                    !isRetitled -> "Start and end of $date"
                    after.title == null -> "No title for $date"
                    else -> "Title of $date: ${after.title}"
                }
        override val request
            get() =
                WriteRequest(
                    "PATCH",
                    "trips/$tripId/days/$date",
                    buildJsonObject {
                        if (after.startTime != before.startTime) put("startTime", after.startTime)
                        if (after.endTime != before.endTime) put("endTime", after.endTime)
                        if (isRetitled) put("title", after.title)
                    },
                )
        override val touches
            get() = listOf(Paths.day(tripId, date)) + listOfNotNull(Paths.trip(tripId).takeIf { isRetitled })
    }

    @Serializable
    @SerialName("remove")
    data class RemoveVisit(
        override val key: String,
        override val tripId: String,
        val date: String,
        val entryId: String,
        val name: String,
    ) : Write {
        override val words get() = "$name taken off $date"
        override val request get() = WriteRequest("DELETE", "trips/$tripId/entries/$entryId")
        override val touches get() = listOf(Paths.day(tripId, date), Paths.ideas(tripId), Paths.trip(tripId))
    }

    @Serializable
    @SerialName("inbox")
    data class AddToInbox(
        override val key: String,
        override val tripId: String,
        val item: InboxItem,
    ) : Write {
        override val words get() = "Inbox: ${item.title ?: item.text ?: item.url}"
        override val typed get() = listOfNotNull(item.url, item.text).joinToString("\n")
        override val request
            get() =
                WriteRequest(
                    "POST",
                    "trips/$tripId/inbox",
                    JsonObject(
                        (json.encodeToJsonElement(InboxItem.serializer(), item) as JsonObject) - "convertedIdeaId",
                    ),
                )
        override val touches get() = listOf(Paths.inbox(tripId))
    }

    @Serializable
    @SerialName("todo")
    data class TickTodo(
        override val key: String,
        override val tripId: String,
        val todoId: String,
        val title: String,
        val done: Boolean,
    ) : Write {
        override val words get() = "$title: ${if (done) "done" else "not done"}"
        override val request
            get() = WriteRequest("PATCH", "trips/$tripId/todos/$todoId", buildJsonObject { put("done", done) })
        override val touches get() = listOf(Paths.todos(tripId))
    }

    @Serializable
    @SerialName("addTodo")
    data class AddTodo(
        override val key: String,
        override val tripId: String,
        val todo: Todo,
    ) : Write {
        override val words get() = "To-do: ${todo.title}"
        override val typed get() = todo.notes
        override val request
            get() =
                WriteRequest(
                    "POST",
                    "trips/$tripId/todos",
                    buildJsonObject {
                        put("id", todo.id)
                        put("title", todo.title)
                        putChanges(Todo(todo.id, todo.title, "", null, false), todo)
                        todo.linkType?.let { put("linkType", it) }
                        todo.linkId?.let { put("linkId", it) }
                        todo.dueRelative?.let { put("dueRelative", it) }
                    },
                )
        override val touches get() = listOf(Paths.todos(tripId))
    }

    /** Only what is different [after] from [before] is sent. */
    @Serializable
    @SerialName("editTodo")
    data class EditTodo(
        override val key: String,
        override val tripId: String,
        val before: Todo,
        val after: Todo,
    ) : Write {
        override val words get() = "To-do: ${after.title}"
        override val typed get() = after.notes
        override val request
            get() =
                WriteRequest(
                    "PATCH",
                    "trips/$tripId/todos/${after.id}",
                    buildJsonObject {
                        putChanges(before, after)
                        // With a date the server drops it by itself.
                        if (before.dueRelative != null && after.dueRelative == null && after.dueDate == null) {
                            put("dueRelative", null)
                        }
                    },
                )
        override val touches get() = listOf(Paths.todos(tripId))
    }

    @Serializable
    @SerialName("removeTodo")
    data class RemoveTodo(
        override val key: String,
        override val tripId: String,
        val todo: Todo,
    ) : Write {
        override val words get() = "${todo.title} deleted"
        override val request get() = WriteRequest("DELETE", "trips/$tripId/todos/${todo.id}")
        override val touches get() = listOf(Paths.todos(tripId))
    }
}

private fun JsonObjectBuilder.putChanges(
    before: Todo,
    after: Todo,
) {
    if (after.title != before.title) put("title", after.title)
    if (after.notes != before.notes) put("notes", after.notes)
    if (after.dueDate != before.dueDate) put("dueDate", after.dueDate)
}

private fun JsonObjectBuilder.putChanges(
    before: Entry,
    after: Entry,
) {
    if (after.note != before.note) put("note", after.note)
    if (after.anchorTime != before.anchorTime) put("anchorTime", after.anchorTime)
    if (after.durationMin != before.durationMin) put("durationMin", after.durationMin)
    if (after.hopMode != before.hopMode) put("hopMode", after.hopMode)
    if (after.hopMinutes != before.hopMinutes) put("hopMinutes", after.hopMinutes)
    if (after.price != before.price) put("price", after.price)
    if (after.currency != before.currency) put("currency", after.currency)
}

/** A Trip to start. Not a [Write]: the screens have nothing to show it on, so it can't wait offline. */
data class NewTrip(
    val id: String,
    val name: String,
    val startDate: String,
    val endDate: String,
) {
    val request
        get() =
            WriteRequest(
                "POST",
                Paths.TRIPS,
                buildJsonObject {
                    put("id", id)
                    put("name", name)
                    put("startDate", startDate)
                    put("endDate", endDate)
                },
            )
}

/** What the app asks the server for, below `/api/`; also the names of the copies it keeps. */
object Paths {
    const val TRIPS = "trips"
    const val ALL_IDEAS = "ideas"
    const val UPDATE = "android/latest"
    const val APK = "android/apk"
    const val CONFIG = "config"
    const val HIGH_SPEED_RAIL = "high-speed-rail"
    const val HIGH_SPEED_LINES = "high-speed-rail/lines"

    /** What a place's source says about it. */
    fun place(ref: String) = "places/details?ref=${Plan.enc(ref)}"

    /** The same of all places in and near a Destination, as far as the server has it. */
    fun places(
        id: String,
        destinationId: String,
    ) = "trips/$id/destinations/$destinationId/places"

    /** The subway and tram lines around it. */
    fun transitLines(
        id: String,
        destinationId: String,
    ) = "trips/$id/destinations/$destinationId/transit-lines"

    fun trip(id: String) = "trips/$id"

    fun ideas(id: String) = "trips/$id/ideas"

    /** Also what is far from its Stops. */
    fun everywhere(id: String) = "trips/$id/ideas?scope=everywhere"

    fun hiddenIdeas(id: String) = "trips/$id/ideas/hidden"

    /** The other answers that are different once the Ideas of a Trip are. */
    fun alsoIdeas(path: String): List<String> {
        val id = path.removePrefix("$TRIPS/").removeSuffix("/ideas")
        return if (path == ideas(id)) listOf(everywhere(id), hiddenIdeas(id), ALL_IDEAS) else emptyList()
    }

    fun inbox(id: String) = "trips/$id/inbox"

    fun todos(id: String) = "trips/$id/todos"

    fun documents(id: String) = "trips/$id/documents"

    /** Of a Document. */
    fun file(
        id: String,
        documentId: String,
    ) = "trips/$id/documents/$documentId/file"

    fun stop(
        id: String,
        stopId: String,
    ) = "trips/$id/stops/$stopId"

    /** With `refresh`, the server first looks up the travel times it is missing. */
    fun day(
        id: String,
        date: String,
    ) = "trips/$id/days/$date?refresh=routes"
}
