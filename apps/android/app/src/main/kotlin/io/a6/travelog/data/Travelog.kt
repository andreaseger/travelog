package io.a6.travelog.data

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.os.SystemClock
import android.util.Log
import androidx.core.content.edit
import io.a6.travelog.BuildConfig
import io.a6.travelog.rules.Clock
import io.a6.travelog.rules.offlineDates
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.merge
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.SerializationException
import kotlinx.serialization.builtins.ListSerializer
import java.io.File
import java.io.IOException
import java.net.ConnectException
import java.net.UnknownHostException
import java.util.concurrent.atomic.AtomicLong

/** One of the server's answers as far as it is here. */
data class Loaded<out T>(
    val value: T? = null,
    /** Why there is nothing newer. */
    val problem: String? = null,
    /** Neither a copy nor an answer yet. */
    val pending: Boolean = true,
)

/** What became of a [Travelog.change]: why it didn't work, or the last answer. */
class Changed(
    val problem: String? = null,
    val answer: String? = null,
)

/** What became of [Travelog.keepIdea]. */
class KeptIdea(
    val idea: Idea? = null,
    val problem: String? = null,
)

/** What became of [Travelog.saveTripNotes]. */
class SavedNotes(
    val problem: String? = null,
    /** The notes as somebody else has left them meanwhile. */
    val newer: String? = null,
)

/** The ground of the maps: our greys, or one with colours. The [key] is in the names of the web's style files. */
enum class MapStyle(
    val key: String,
    val label: String,
) {
    QUIET("quiet", "Quiet"),
    NATURAL("natural", "Natural"),
    OUTDOORS("outdoors", "Outdoors"),
    CITY("city", "City"),
}

/** What this phone's maps show besides the trip, the same choices as on the web. */
data class MapLayers(
    val style: MapStyle = MapStyle.QUIET,
    /** Railways and stations, and subway and tram lines in their own colours. */
    val transport: Boolean = false,
)

enum class Fit { OK, UPDATE_APP, UPDATE_SERVER }

data class Message(
    val text: String,
    val undo: (() -> Unit)? = null,
)

/** Everything behind the screens: the session, the copies of the server's answers, and the changes on their way. */
class Travelog(
    private val context: Context,
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val api = Api()
    private val prefs = context.getSharedPreferences("travelog", Context.MODE_PRIVATE)
    private val copies = Copies(File(context.filesDir, "copies"))
    private val outbox = Outbox(File(context.filesDir, "outbox.json"))

    private val updater =
        Updater(context, scope, api) { asked, status ->
            if (asked == session.value) answered(status)
        }

    private val documentFiles =
        DocumentFiles(context, scope, api) { asked, status ->
            if (asked == session.value) answered(status)
        }

    val pictures = Pictures(File(context.cacheDir, "pictures"))

    /** The Document that is being downloaded. */
    val openingDocument: StateFlow<Opening?> = documentFiles.opening

    fun forgetDocumentProblem(id: String) = documentFiles.forgetProblem(id)

    /** Needs a connection the first time. */
    fun openDocument(
        tripId: String,
        document: Document,
    ) {
        session.value?.let { documentFiles.open(it, tripId, document) }
    }

    /** A newer version of this app. */
    val update: StateFlow<Update?> = updater.update

    /** One at a time, in order. */
    private val sending = Mutex()
    private val copiesLoaded = MutableStateFlow(emptyMap<String, Loaded<String>>())

    /** Numbers the requests: an answer never replaces that of a later one. */
    private val tickets = AtomicLong()
    private val stored = mutableMapOf<String, Long>()

    private val _session = MutableStateFlow(readSession())
    val session: StateFlow<Session?> = _session

    private val _signedOut = MutableStateFlow(false)

    /** The server no longer takes the session; everything stays until the same person signs in again. */
    val signedOut: StateFlow<Boolean> = _signedOut

    private val _writes = MutableStateFlow(emptyList<Write>())

    /** The changes on their way. */
    val writes: StateFlow<List<Write>> = _writes

    private val _refused = MutableStateFlow(emptyList<Kept>())

    /** The changes the server didn't take, until they are discarded: what was typed isn't lost. */
    val refused: StateFlow<List<Kept>> = _refused

    /** How many changes only another version of the app can read. */
    val unreadable get() = outbox.unreadable.size

    private val _online = MutableStateFlow(true)
    val online: StateFlow<Boolean> = _online

    private val _fit = MutableStateFlow<Fit?>(null)

    /** Null until the server has said it. */
    val fit: StateFlow<Fit?> = _fit

    private val _tripId = MutableStateFlow(prefs.getString(TRIP, null))

    /** The Trip opened last. */
    val tripId: StateFlow<String?> = _tripId

    private val _mapLayers =
        MutableStateFlow(MapLayers(savedMapStyle(), prefs.getBoolean(TRANSPORT, false)))

    /** Of this phone, whoever is signed in; every open map follows. */
    val mapLayers: StateFlow<MapLayers> = _mapLayers

    private fun savedMapStyle(): MapStyle {
        val saved = prefs.getString(MAP_STYLE, null)
        // Before there were more than two, only this was kept.
        if (saved == null && prefs.getBoolean(NATURAL, false)) return MapStyle.NATURAL
        return MapStyle.entries.firstOrNull { it.key == saved } ?: MapStyle.QUIET
    }

    fun setMapLayers(layers: MapLayers) {
        _mapLayers.value = layers
        prefs.edit {
            putString(MAP_STYLE, layers.style.key)
            putBoolean(TRANSPORT, layers.transport)
        }
    }

    /** A screen is open. */
    private var inFront = false

    private val messageChannel = Channel<Message>(Channel.BUFFERED)
    val messages = messageChannel.receiveAsFlow()

    init {
        val (refused, waiting) = outbox.read().partition { it.refused != null }
        _refused.value = refused
        _writes.value = waiting.map { it.write }
        context.getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(
            object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    // What was missed meanwhile.
                    val back = !_online.value
                    // The widget runs the app too, many times a day: that is no reason to fetch the whole Trip.
                    scope.launch { if (inFront) resume(all = back) else send() }
                }

                override fun onLost(network: Network) {
                    _online.value = false
                }
            },
        )
    }

    fun say(
        text: String,
        undo: (() -> Unit)? = null,
    ) {
        messageChannel.trySend(Message(text, undo))
    }

    // Reading

    /** An answer of the server, from its copy first. The caller decides when to [refresh] it. */
    fun <T> observe(
        path: String,
        of: DeserializationStrategy<T>,
    ): Flow<Loaded<T>> =
        copiesLoaded
            .map { it[path] ?: load(path) }
            .distinctUntilChanged()
            .map { loaded ->
                // A copy from before an update of the app may lack something: as if there were none.
                val value =
                    loaded.value?.let { text ->
                        try {
                            json.decodeFromString(of, text)
                        } catch (e: SerializationException) {
                            Log.w(TAG, "Can't read $path", e)
                            null
                        }
                    }
                Loaded(value, loaded.problem, loaded.pending || (loaded.value != null && value == null))
            }.flowOn(Dispatchers.Default)

    /** What the phone has of an answer now, with the changes on their way. */
    suspend fun <T> current(
        path: String,
        of: DeserializationStrategy<T>,
        change: (T, Write) -> T = { value, _ -> value },
    ): T? = observe(path, of).with(writes, change).first().value

    /** Something may look different: an answer, a change, the Trip, who is signed in or the map. */
    val changes: Flow<Unit> = merge(copiesLoaded, _writes, _tripId, _session, _mapLayers).map {}

    private suspend fun load(path: String): Loaded<String> {
        val text = withContext(Dispatchers.IO) { copies.read(path) }
        val loaded = Loaded(text, pending = text == null)
        // An answer that came in meanwhile wins.
        copiesLoaded.update { if (path in it) it else it + (path to loaded) }
        return copiesLoaded.value.getValue(path)
    }

    fun syncedAt(path: String): Long? = copies.time(path)

    /** Fetches the newest answer. False when there was none and it is worth trying again later. */
    suspend fun refresh(path: String): Boolean {
        val session = session.value ?: return false
        val fit = fitFor(session)
        if (fit == null || fit == Fit.UPDATE_APP) {
            // Too old for the server's answers: the copies are what this app can still read.
            fail(path, if (fit == null) "No connection" else "This app is too old for the server")
            return false
        }
        val ticket = tickets.incrementAndGet()
        val answer =
            try {
                api.get(session.server, path, session.cookie)
            } catch (e: IOException) {
                Log.i(TAG, "No answer for $path: $e")
                _online.value = false
                fail(path, "No connection")
                return false
            } catch (e: HttpError) {
                if (session != this.session.value) return false
                answered(e.status)
                if (e.status == 404) forget(path)
                fail(path, e.message ?: "Error")
                return !e.passes
            }
        if (session != this.session.value) return false
        answered(200)
        if ((stored[path] ?: 0) > ticket) return true
        stored[path] = ticket
        copiesLoaded.update { it + (path to Loaded(answer.body, pending = false)) }
        withContext(Dispatchers.IO) {
            try {
                copies.write(path, answer.body)
            } catch (e: IOException) {
                // The phone is full. The screens have the answer all the same.
                Log.w(TAG, "No copy of $path", e)
            }
        }
        tidyDocuments(path, answer.body)
        return true
    }

    /** [refresh] for a screen, which doesn't wait for it. */
    fun fetch(path: String) {
        scope.launch { refresh(path) }
    }

    /** What changes with [touches]: the other lists of Ideas too, once a screen has shown them. */
    private fun shownWith(touches: List<String>) =
        touches + touches.flatMap(Paths::alsoIdeas).filter { it in copiesLoaded.value }

    private fun answered(status: Int) {
        _online.value = true
        _signedOut.value = status == 401
    }

    private suspend fun fail(
        path: String,
        problem: String,
    ) {
        val before = copiesLoaded.value[path] ?: load(path)
        copiesLoaded.update { it + (path to before.copy(problem = problem, pending = false)) }
    }

    private suspend fun forget(path: String) {
        copiesLoaded.update { it + (path to Loaded(pending = false)) }
        withContext(Dispatchers.IO) { copies.remove(path) }
        // The Trip isn't there for this user any more, or it has no Documents.
        val tripId = path.removePrefix("${Paths.TRIPS}/").removeSuffix("/documents")
        if (path == Paths.trip(tripId) || path == Paths.documents(tripId)) documentFiles.keepOnly(tripId, emptySet())
    }

    /** Files go with their link: what the new [answer] doesn't have isn't kept on the phone. */
    private suspend fun tidyDocuments(
        path: String,
        answer: String,
    ) {
        val tripId = path.removePrefix("${Paths.TRIPS}/").removeSuffix("/documents")
        try {
            when (path) {
                Paths.TRIPS -> {
                    val trips = json.decodeFromString(ListSerializer(TripSummary.serializer()), answer)
                    documentFiles.keepOnlyTrips(trips.map { it.id }.toSet())
                }

                Paths.documents(tripId) -> {
                    val documents = json.decodeFromString<Documents>(answer).documents
                    documentFiles.keepOnly(tripId, documents.map { it.id }.toSet())
                }
            }
        } catch (e: SerializationException) {
            Log.w(TAG, "Can't read $path", e)
        }
    }

    fun open(tripId: String?) {
        _tripId.value = tripId
        prefs.edit { putString(TRIP, tripId) }
    }

    private val keeping = Mutex()

    /** The Trip, and the session it was for: signing out deletes the copies. */
    private var kept: Pair<Session?, String>? = null
    private var keptAt = 0L

    /**
     * Fetches what the phone needs of a Trip offline: everything but the Day Plans far from today. Unless it
     * is for [all] of it, once in ten minutes is enough: the screens fetch what they show by themselves.
     */
    suspend fun keep(
        tripId: String,
        all: Boolean = false,
    ) = keeping.withLock {
        val wanted = session.value to tripId
        val recent = wanted == kept && SystemClock.elapsedRealtime() - keptAt < KEEP_MS
        if (recent && !all) return@withLock
        if (fetchAll(tripId) && wanted.first == session.value) {
            kept = wanted
            keptAt = SystemClock.elapsedRealtime()
        }
    }

    private suspend fun fetchAll(tripId: String): Boolean {
        if (!refresh(Paths.trip(tripId))) return false
        val overview = copiesLoaded.value[Paths.trip(tripId)]?.value ?: return false
        val trip = runCatching { json.decodeFromString<Overview>(overview) }.getOrNull() ?: return false
        val today = Clock.now(trip)
        val stops = trip.stops.filter { it.departDate >= today.date }.take(2)
        val paths =
            listOf(Paths.ideas(tripId), Paths.inbox(tripId), Paths.todos(tripId), Paths.documents(tripId)) +
                Paths.ALL_IDEAS +
                // Without Stops nothing is near one, and all of them are shown.
                listOfNotNull(Paths.everywhere(tripId).takeIf { trip.stops.isEmpty() }) +
                offlineDates(trip, today.date).map { Paths.day(tripId, it) } +
                stops.map { Paths.stop(tripId, it.id) }
        var complete = true
        for (path in paths) {
            if (refresh(path)) continue
            // One answer the server fails at doesn't keep the others from the phone.
            if (!_online.value || _signedOut.value) return false
            complete = false
        }
        // Not worth starting all over for: an Idea fetches its own when it is opened.
        val destinations = stops.map { it.destinationId }.distinct()
        for (id in destinations) keepPlaces(tripId, id)
        // They can take minutes, and nothing waits for them.
        if (mapLayers.value.transport) scope.launch { for (id in destinations) keepLines(tripId, id) }
        return complete
    }

    // Writing

    /** The job is done once the changes are in the file: from then on they aren't lost. */
    fun write(vararg changes: Write): Job {
        _writes.update { it + changes }
        val saved = scope.launch { saveOutbox() }
        scope.launch {
            saved.join()
            send()
        }
        return saved
    }

    /**
     * Changes something the server has to work out, such as the route: now or not at all, unlike [write].
     * Sends the [requests] in order up to the first that fails, then fetches what they [touch][touches].
     * [said] is shown when all of them worked, also when the screen that asked is gone by then.
     */
    suspend fun change(
        vararg requests: WriteRequest,
        touches: List<String>,
        said: String? = null,
    ): Changed =
        // Goes on when the screen that asked is left: half of it would be worse.
        scope
            .async {
                var changed = Changed()
                for (request in requests) if (changed.problem == null) changed = sendNow(request)
                if (said != null && changed.problem == null) say(said)
                for (path in shownWith(touches)) if (!refresh(path)) break
                changed
            }.await()

    private suspend fun sendNow(request: WriteRequest): Changed {
        val session = session.value ?: return Changed("Sign in first.")
        when (fitFor(session)) {
            Fit.OK -> {}

            Fit.UPDATE_APP -> {
                return Changed("This app is too old for the server. Update the app first.")
            }

            Fit.UPDATE_SERVER -> {
                return Changed("The server is too old for this app. Update the server first.")
            }

            null -> {
                return Changed(OFFLINE)
            }
        }
        // What was done before it has to be there before it.
        send()
        if (_writes.value.isNotEmpty()) {
            val waiting = "Earlier changes are still waiting to be sent. Try again."
            return Changed(if (_online.value) waiting else OFFLINE)
        }

        suspend fun post() = request.run { api.send(session.server, method, path, body, session.cookie, key) }
        val answer =
            try {
                try {
                    post()
                } catch (e: ConnectException) {
                    throw e
                } catch (e: UnknownHostException) {
                    throw e
                } catch (e: IOException) {
                    // It may have arrived and only the answer got lost: with the same key the server tells again.
                    Log.i(TAG, "Asking again: $e")
                    post()
                }
            } catch (e: IOException) {
                Log.i(TAG, "Not changed: $e")
                if (session == this.session.value) _online.value = false
                return Changed(OFFLINE)
            } catch (e: HttpError) {
                if (session != this.session.value) return Changed(SIGNED_OUT)
                answered(e.status)
                // What was to be deleted is gone already.
                return Changed(e.message.takeUnless { e.status == 404 && request.method == "DELETE" })
            }
        if (session != this.session.value) return Changed(SIGNED_OUT)
        answered(200)
        return Changed(answer = answer.body)
    }

    /** [change] of the route. Days, Stops and To-dos follow from it, so the phone's copies are fetched again. */
    suspend fun changeRoute(
        tripId: String,
        vararg requests: WriteRequest,
        said: String? = null,
        /** Also fetched before this is over. */
        also: List<String> = emptyList(),
    ): Changed =
        scope
            .async {
                change(*requests, touches = listOf(Paths.trip(tripId)) + also, said = said).also {
                    scope.launch { if (this@Travelog.tripId.value == tripId) keep(tripId, all = true) }
                }
            }.await()

    /** What takes back a [changeRoute], or null when the server didn't say how. */
    fun undoOf(
        tripId: String,
        changed: Changed,
    ): (() -> Unit)? {
        val answer = changed.answer ?: return null
        val undo = runCatching { json.decodeFromString<RouteChanged>(answer) }.getOrNull()?.undo
        if (undo.isNullOrEmpty()) return null
        return undoBy(tripId, Plan.undo(tripId, undo))
    }

    /** Takes back a [changeRoute] with a [request] of its own. */
    fun undoBy(
        tripId: String,
        request: WriteRequest,
    ): () -> Unit =
        {
            scope.launch {
                changeRoute(tripId, request).problem?.let { say("That didn't work: $it") }
            }
        }

    /**
     * Creates a Trip and opens it, or says why not. When the Trip is there already, from a try whose answer was
     * lost, it gets the name and dates of now. The same goes for [keepIdea] and [addStop].
     */
    suspend fun createTrip(trip: NewTrip): String? {
        val touches = listOf(Paths.TRIPS)
        change(trip.request, touches = touches).problem?.let { problem ->
            val trips = last(Paths.TRIPS, ListSerializer(TripSummary.serializer())).orEmpty()
            if (trips.none { it.id == trip.id }) return problem
            val update = Plan.setTripDates(trip.id, trip.startDate, trip.endDate, name = trip.name)
            change(update, touches = touches).problem?.let { return it }
        }
        open(trip.id)
        return null
    }

    /** Creates the Idea [id] with [create], or brings it to [fields] when it is there already. */
    suspend fun keepIdea(
        tripId: String,
        id: String,
        create: WriteRequest,
        fields: IdeaFields,
        touches: List<String> = listOf(Paths.ideas(tripId)),
    ): KeptIdea {
        val changed = change(create, touches = touches)

        fun kept() = last(Paths.ideas(tripId), ListSerializer(Idea.serializer()))?.find { it.id == id }
        if (changed.problem == null) {
            // The list may not have come; then the answer itself has it.
            val answered = { changed.answer?.let { runCatching { json.decodeFromString<Idea>(it) }.getOrNull() } }
            return KeptIdea(kept() ?: answered())
        }
        val idea = kept() ?: return KeptIdea(problem = changed.problem)
        if (fields == IdeaFields()) return KeptIdea(idea)
        val problem = change(Plan.updateIdea(tripId, id, fields), touches = touches).problem
        return KeptIdea(kept() ?: idea, problem)
    }

    /** Hides an Idea on this Trip, with its Visits. Undo brings both back. */
    fun hideIdea(
        tripId: String,
        idea: Idea,
    ) = finish {
        val days = idea.visits.map { it.date }.distinct()
        val touches = listOf(Paths.ideas(tripId), Paths.trip(tripId)) + days.map { Paths.day(tripId, it) }
        val changed = change(Plan.hideIdea(tripId, idea.id), touches = touches)
        val undo =
            changed.answer
                ?.let { runCatching { json.decodeFromString<RouteChanged>(it) }.getOrNull() }
                ?.undo
                .orEmpty()
        if (changed.problem != null) {
            say("${idea.name} isn't hidden. ${changed.problem}")
        } else {
            say("${idea.name} is hidden on this Trip") {
                finish {
                    change(Plan.undo(tripId, undo), touches = touches).problem?.let { say("That didn't work: $it") }
                }
            }
        }
    }

    fun showIdea(
        tripId: String,
        idea: HiddenIdea,
    ) = finish {
        change(Plan.showIdea(tripId, idea.id), touches = listOf(Paths.ideas(tripId)))
            .problem
            ?.let { say("${idea.name} is still hidden. $it") }
    }

    /** Changes something in All Ideas, or says why not. */
    suspend fun changeShared(
        request: WriteRequest,
        said: String? = null,
    ) = change(request, touches = listOf(Paths.ALL_IDEAS), said = said).problem

    /** Saves an Idea without a Trip, or says why not. A place that was there already stays the one it was. */
    suspend fun addShared(
        id: String,
        source: IdeaSource,
        session: String,
    ): String? {
        val changed = change(Plan.createShared(id, source, session), touches = listOf(Paths.ALL_IDEAS))

        fun kept() = last(Paths.ALL_IDEAS, ListSerializer(SharedIdea.serializer()))?.find { it.id == id }
        val made =
            changed.answer?.let { runCatching { json.decodeFromString<SharedIdea>(it) }.getOrNull() }
                // From an earlier try whose answer was lost.
                ?: kept()
        if (made == null) return changed.problem
        if (made.id != id) {
            say("${made.name} was among your Ideas already")
        } else {
            say("${made.name} added to All Ideas") {
                finish {
                    changeShared(Plan.deleteShared(id))?.let { say("${made.name} wasn't removed. $it") }
                }
            }
        }
        return null
    }

    /** Adds the Stop to the route as it is now, or says why not. */
    suspend fun addStop(
        tripId: String,
        stop: NewStop,
    ): String? {
        val path = Paths.trip(tripId)
        // An old copy could make two Stops overlap: the server takes the dates as they are.
        if (!refresh(path)) return OFFLINE

        fun route() = last(path, Overview.serializer())
        val now = route() ?: return OFFLINE
        val plan = stop.planIn(now)
        if (now.stops.any { it.id == stop.id }) return null
        if (plan != stop.plan) return "The route has changed meanwhile. Look at the dates and add it again."
        plan.problem?.let { return it }
        val problem = changeRoute(tripId, *stop.requests(tripId, now).toTypedArray()).problem
        return problem.takeUnless { route()?.stops.orEmpty().any { it.id == stop.id } }
    }

    /** Replaces the Trip notes, unless they aren't [before] any more. */
    suspend fun saveTripNotes(
        tripId: String,
        before: String,
        notes: String,
    ): SavedNotes {
        val path = Paths.trip(tripId)

        fun now() = last(path, Overview.serializer())?.trip?.notes
        if (!refresh(path)) return SavedNotes(copiesLoaded.value[path]?.problem.takeIf { _online.value } ?: OFFLINE)
        val now = now() ?: return SavedNotes("This Trip isn't there any more.")
        if (now == notes) return SavedNotes()
        if (now != before) return SavedNotes("The notes were changed elsewhere meanwhile.", now)
        val problem = change(Plan.setTripNotes(tripId, notes), touches = listOf(path)).problem
        // It may have worked, and only the answer got lost.
        return SavedNotes(problem.takeUnless { now() == notes })
    }

    /**
     * Gives something the photo with this id, or none with null; [request] makes the request for it. Undo goes
     * back to [before]. Returns why it didn't work.
     */
    suspend fun setPicture(
        before: String?,
        photoId: String?,
        touches: List<String>,
        request: (String?) -> WriteRequest,
    ): String? {
        change(request(photoId), touches = touches).problem?.let { return "The picture didn't change: $it" }
        say(if (photoId == null) "Picture removed" else "Picture saved") {
            finish {
                change(request(before), touches = touches).problem?.let { say("The picture didn't change: $it") }
            }
        }
        return null
    }

    /** Runs what belongs to a screen on, also when the screen is left meanwhile. */
    fun finish(block: suspend () -> Unit) {
        scope.launch(Dispatchers.Main.immediate) { block() }
    }

    /** Asks the server something that is of no use later, such as a search. */
    suspend fun <T> ask(
        path: String,
        of: DeserializationStrategy<T>,
    ): Loaded<T> {
        val session = session.value ?: return Loaded(problem = "Sign in first.", pending = false)
        return try {
            val answer = api.get(session.server, path, session.cookie)
            if (session == this.session.value) answered(200)
            Loaded(withContext(Dispatchers.Default) { json.decodeFromString(of, answer.body) }, pending = false)
        } catch (e: IOException) {
            Log.i(TAG, "No answer: $e")
            if (session == this.session.value) _online.value = false
            Loaded(problem = OFFLINE, pending = false)
        } catch (e: HttpError) {
            if (session == this.session.value) answered(e.status)
            Loaded(problem = e.message, pending = false)
        } catch (e: SerializationException) {
            Log.w(TAG, "Can't read an answer", e)
            Loaded(problem = "The server answered with something else than expected.", pending = false)
        }
    }

    /** The suggestions looked at last, for coming back to them. */
    private var suggested: Pair<String, Suggestions>? = null

    fun suggested(path: String) = suggested?.takeIf { it.first == path }?.second

    /** Asks for suggestions until the server has them, which can take minutes, and tells when it does. */
    suspend fun suggest(
        path: String,
        onWait: () -> Unit,
    ): Loaded<Suggestions> {
        repeat(SUGGEST_TRIES) {
            val answer = ask(path, FoundSuggestions.serializer())
            answer.problem?.let { return Loaded(problem = it, pending = false) }
            answer.value?.found?.let {
                suggested = path to it
                return Loaded(it, pending = false)
            }
            onWait()
            delay(1000)
        }
        return Loaded(problem = "Wikivoyage is slow to answer. Try again in a few minutes.", pending = false)
    }

    /** What the travel guide says about the Ideas in and near a Destination: a copy for each. */
    private suspend fun keepPlaces(
        tripId: String,
        destinationId: String,
    ): Boolean {
        val asked = session.value
        val answer = ask(Paths.places(tripId, destinationId), KnownPlaces.serializer())
        val places = answer.value?.places ?: return false
        if (asked != session.value) return true
        for (place in places) {
            val details = runCatching { json.decodeFromJsonElement(PlaceDetails.serializer(), place) }.getOrNull()
            if (details?.guide != null) {
                val path = Paths.place(details.ref)
                copiesLoaded.update { if (path in it) it + (path to Loaded("$place", pending = false)) else it }
                withContext(Dispatchers.IO) { runCatching { copies.write(path, "$place") } }
            }
        }
        return true
    }

    /**
     * Sees to it that there is a copy of the lines around a Destination, not older than a day: they hardly ever
     * change. Asks until the server has them, which can take a minute. Returns why there is nothing newer.
     */
    suspend fun keepLines(
        tripId: String,
        destinationId: String,
    ): String? {
        val path = Paths.transitLines(tripId, destinationId)
        val asked = session.value
        val keptAt = withContext(Dispatchers.IO) { copies.time(path) } ?: 0
        if (System.currentTimeMillis() - keptAt < LINES_MS) return null
        repeat(LINES_TRIES) {
            val answer = ask(path, FoundLines.serializer())
            // Signed out meanwhile: nothing of it may stay.
            if (asked != session.value) return null
            answer.problem?.let { return it }
            val found = answer.value
            if (found?.lines != null) {
                val text = json.encodeToString(found)
                copiesLoaded.update { it + (path to Loaded(text, pending = false)) }
                withContext(Dispatchers.IO) { runCatching { copies.write(path, text) } }
                return null
            }
            delay(3000)
        }
        return "The lines are still being fetched"
    }

    /** The answer that is in memory; without what is waiting. */
    fun <T> last(
        path: String,
        of: DeserializationStrategy<T>,
    ): T? = copiesLoaded.value[path]?.value?.let { runCatching { json.decodeFromString(of, it) }.getOrNull() }

    /** Gives up on a change that is waiting. */
    fun discard(write: Write) {
        _writes.update { it - write }
        scope.launch { saveOutbox() }
    }

    fun discard(refused: Kept) {
        _refused.update { it - refused }
        scope.launch { saveOutbox() }
    }

    private val saving = Mutex()

    private suspend fun saveOutbox() =
        saving.withLock {
            val all = _refused.value + _writes.value.map { Kept(it) }
            try {
                withContext(Dispatchers.IO) { outbox.write(all) }
            } catch (e: IOException) {
                Log.w(TAG, "Outbox", e)
                say("The phone is full. Keep Travelog open until your changes are sent.")
            }
        }

    /** Sends what is waiting, oldest first, until it is all there or the server can't be reached. */
    private suspend fun send(): Unit =
        sending.withLock {
            while (true) {
                val session = session.value ?: return
                val write = _writes.value.firstOrNull() ?: return
                // A server that has moved on could refuse or misread it: then it waits for the update.
                if (fitFor(session) != Fit.OK) return
                val (method, path, body) = write.request.run { Triple(method, path, body) }
                try {
                    api.send(session.server, method, path, body, session.cookie, write.key)
                    // Signed out meanwhile: nothing of it may reach whoever is next.
                    if (session != this.session.value) return
                    answered(200)
                } catch (e: IOException) {
                    Log.i(TAG, "Not sent, will try again: $e")
                    _online.value = false
                    return
                } catch (e: HttpError) {
                    if (session != this.session.value) return
                    answered(e.status)
                    if (e.passes) return
                    // What was to be removed is gone already: nothing to tell.
                    if (e.status != 404 || method != "DELETE") refuse(write, e.message.orEmpty())
                }
                // The change stays on top until the server's own version of it is here.
                for (changed in shownWith(write.touches)) if (!refresh(changed)) return
                _writes.update { it - write }
                saveOutbox()
            }
        }

    private suspend fun refuse(
        write: Write,
        reason: String,
    ) {
        // Discarded while it was on its way.
        if (write !in _writes.value) return
        _refused.update { it + Kept(write, reason) }
        _writes.update { it - write }
        saveOutbox()
        say("Not saved: ${write.words}. It is under More.")
    }

    /** Back in front, or back online. */
    private suspend fun resume(all: Boolean = false) {
        val session = session.value ?: return
        checkFit(session)
        if (session == this.session.value) updater.check(session)
        send()
        tripId.value?.let { keep(it, all) }
        // A screen that is open and couldn't load, such as a day far from today.
        if (all) for ((path, loaded) in copiesLoaded.value) if (loaded.problem != null && !refresh(path)) return
    }

    /** Downloads the newer version and opens Android's installer. */
    fun installUpdate() {
        session.value?.let(updater::install)
    }

    fun start() {
        inFront = true
        scope.launch { resume() }
    }

    fun stop() {
        inFront = false
    }

    /** For the widget, without all that the screens need: sends what is waiting, then fetches [paths]. */
    suspend fun sync(paths: List<String>) {
        checkFit(session.value ?: return)
        send()
        for (path in paths) if (!refresh(path)) return
    }

    fun retry() {
        scope.launch { resume(all = true) }
        if (tripId.value == null) fetch(Paths.TRIPS)
    }

    private val fitting = Mutex()

    /** Asks the server only as long as it hasn't said. */
    private suspend fun fitFor(session: Session): Fit? {
        fitting.withLock { if (_fit.value == null) checkFit(session) }
        return _fit.value
    }

    private suspend fun checkFit(session: Session) {
        val answer =
            try {
                api.get(session.server, "health")
            } catch (_: IOException) {
                _online.value = false
                return
            } catch (_: HttpError) {
                return
            }
        if (session.server != this.session.value?.server) return
        _online.value = true
        fitOf(answer.body)?.let { _fit.value = it }
    }

    // Signing in and out

    /** The page to open in the browser, or null when [typed] is no address. */
    fun startSignIn(typed: String): String? {
        val server = SignIn.serverOf(typed, allowHttp = BuildConfig.DEBUG) ?: return null
        val verifier = SignIn.newVerifier()
        // On disk: the browser is in front meanwhile, and Android may stop the app.
        prefs.edit {
            putString(SERVER, server)
            putString(VERIFIER, verifier)
        }
        return SignIn.page(server, verifier, BuildConfig.DEBUG)
    }

    /** The address typed last, to start from. */
    val lastServer get() = prefs.getString(SERVER, null).orEmpty()

    fun finishSignIn(code: String) {
        val server = prefs.getString(SERVER, null)
        val verifier = prefs.getString(VERIFIER, null)
        if (server == null || verifier == null) return
        scope.launch {
            try {
                val body = json.parseToJsonElement("""{"code":${json.encodeToString(code)},"verifier":"$verifier"}""")
                val answer = api.send(server, "POST", "auth/app/session", body)
                val cookie = answer.cookie ?: throw HttpError(500, "The server sent no session")
                signedIn(Session(server, cookie, json.decodeFromString<User>(answer.body)))
            } catch (e: IOException) {
                Log.w(TAG, "Sign-in", e)
                say("$server can't be reached. Try again.")
            } catch (e: HttpError) {
                say(e.message ?: "That didn't work. Try again.")
            } catch (e: SerializationException) {
                Log.w(TAG, "Sign-in", e)
                say("$server answered with something else than expected.")
            }
        }
    }

    private suspend fun signedIn(session: Session) {
        val before = this.session.value
        // Somebody else, or another server: nothing of the one before may show up or be sent.
        if (before != null && (before.user.id != session.user.id || before.server != session.server)) clear()
        prefs.edit {
            putString(SESSION, json.encodeToString(session))
            remove(VERIFIER)
        }
        _session.value = session
        _signedOut.value = false
        resume(all = true)
    }

    fun signOut() {
        val session = session.value ?: return
        scope.launch {
            // Offline the server keeps the session until it runs out, or is ended under Settings on the web.
            runCatching { api.send(session.server, "POST", "auth/sign-out", cookie = session.cookie) }
                .onFailure { Log.w(TAG, "Sign-out", it) }
        }
        scope.launch { clear() }
    }

    private suspend fun clear() {
        prefs.edit {
            remove(SESSION)
            remove(TRIP)
        }
        _session.value = null
        _tripId.value = null
        _signedOut.value = false
        _fit.value = null
        _writes.value = emptyList()
        _refused.value = emptyList()
        saving.withLock { withContext(Dispatchers.IO) { outbox.clear() } }
        suggested = null
        copiesLoaded.value = emptyMap()
        withContext(Dispatchers.IO) { copies.clear() }
        updater.clear()
        documentFiles.clear()
        pictures.clear()
    }

    private fun readSession() =
        prefs.getString(SESSION, null)?.let { runCatching { json.decodeFromString<Session>(it) }.getOrNull() }

    companion object {
        private const val TAG = "Travelog"
        private const val SESSION = "session"
        private const val SERVER = "server"
        private const val VERIFIER = "verifier"
        private const val TRIP = "trip"
        private const val OFFLINE = "No connection. This needs one; try again."
        private const val SIGNED_OUT = "You were signed out."
        private const val SUGGEST_TRIES = 30
        private const val MAP_STYLE = "mapStyle"
        private const val NATURAL = "mapNatural"
        private const val TRANSPORT = "mapTransport"
        private const val LINES_MS = 24 * 60 * 60_000L

        /** The server's source has 75 s to answer, and a request for another city may be before this one. */
        private const val LINES_TRIES = 20
        private const val KEEP_MS = 10 * 60_000L

        /** Whether app and server understand each other; null when the answer isn't Travelog's. */
        fun fitOf(health: String): Fit? {
            val answer = runCatching { json.decodeFromString<Health>(health) }.getOrNull() ?: return null
            return when {
                answer.api == null || answer.api.current < APP_API -> Fit.UPDATE_SERVER
                answer.api.oldest > APP_API -> Fit.UPDATE_APP
                else -> Fit.OK
            }
        }
    }
}

/** The server's answer with the changes on top that it doesn't have yet. */
fun <T> Flow<Loaded<T>>.with(
    writes: Flow<List<Write>>,
    change: (T, Write) -> T,
): Flow<Loaded<T>> =
    combine(writes) { loaded, waiting ->
        loaded.copy(value = loaded.value?.let { waiting.fold(it, change) })
    }
