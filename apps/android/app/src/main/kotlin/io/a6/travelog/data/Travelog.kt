package io.a6.travelog.data

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.util.Log
import androidx.core.content.edit
import io.a6.travelog.BuildConfig
import io.a6.travelog.rules.Clock
import io.a6.travelog.rules.offlineDates
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.SerializationException
import java.io.File
import java.io.IOException
import java.util.concurrent.atomic.AtomicLong

/** One of the server's answers as far as it is here. */
data class Loaded<out T>(
    val value: T? = null,
    /** Why there is nothing newer. */
    val problem: String? = null,
    /** Neither a copy nor an answer yet. */
    val pending: Boolean = true,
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

    private val _writes = MutableStateFlow(outbox.read())
    val writes: StateFlow<List<Write>> = _writes

    private val _online = MutableStateFlow(true)
    val online: StateFlow<Boolean> = _online

    private val _fit = MutableStateFlow(Fit.OK)
    val fit: StateFlow<Fit> = _fit

    private val _tripId = MutableStateFlow(prefs.getString(TRIP, null))

    /** The Trip opened last. */
    val tripId: StateFlow<String?> = _tripId

    private val messageChannel = Channel<Message>(Channel.BUFFERED)
    val messages = messageChannel.receiveAsFlow()

    init {
        context.getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(
            object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    scope.launch { resume() }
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
        val session = session.value ?: return true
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
                answered(e.status)
                if (e.status == 404) forget(path)
                fail(path, e.message ?: "Error")
                return true
            }
        answered(200)
        if (session != this.session.value || (stored[path] ?: 0) > ticket) return true
        stored[path] = ticket
        copiesLoaded.update { it + (path to Loaded(answer.body, pending = false)) }
        withContext(Dispatchers.IO) { copies.write(path, answer.body) }
        return true
    }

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
    }

    fun open(tripId: String?) {
        _tripId.value = tripId
        prefs.edit { putString(TRIP, tripId) }
    }

    /** Fetches what the phone needs of a Trip offline: everything but the Day Plans far from today. */
    suspend fun keep(tripId: String) {
        if (!refresh(Paths.trip(tripId))) return
        val overview = copiesLoaded.value[Paths.trip(tripId)]?.value ?: return
        val trip = runCatching { json.decodeFromString<Overview>(overview) }.getOrNull() ?: return
        val today = Clock.now(trip)
        val stops = trip.stops.filter { it.departDate >= today.date }.take(2)
        val paths =
            listOf(Paths.ideas(tripId), Paths.inbox(tripId), Paths.todos(tripId)) +
                offlineDates(trip, today.date).map { Paths.day(tripId, it) } +
                stops.map { Paths.stop(tripId, it.id) }
        for (path in paths) if (!refresh(path)) return
    }

    // Writing

    fun write(vararg changes: Write) {
        _writes.update { it + changes }
        scope.launch {
            saveOutbox()
            send()
        }
    }

    /** Gives up on a change that is waiting. */
    fun discard(write: Write) {
        _writes.update { it - write }
        scope.launch { saveOutbox() }
    }

    private val saving = Mutex()

    private suspend fun saveOutbox() = saving.withLock { withContext(Dispatchers.IO) { outbox.write(_writes.value) } }

    /** Sends what is waiting, oldest first, until it is all there or the server can't be reached. */
    private suspend fun send(): Unit =
        sending.withLock {
            while (true) {
                val session = session.value ?: return
                val write = _writes.value.firstOrNull() ?: return
                val (method, path, body) = write.request.run { Triple(method, path, body) }
                try {
                    api.send(session.server, method, path, body, session.cookie, write.key)
                    answered(200)
                } catch (e: IOException) {
                    Log.i(TAG, "Not sent, will try again: $e")
                    _online.value = false
                    return
                } catch (e: HttpError) {
                    answered(e.status)
                    // Signed out, or the server is in trouble: neither is the change's fault.
                    if (e.status == 401 || e.status == 429 || e.status >= 500) return
                    // What was to be removed is gone already: nothing to tell.
                    if (e.status != 404 || write !is Write.RemoveVisit) say("Not saved: ${write.words}. ${e.message}")
                }
                // The change stays on top until the server's own version of it is here.
                for (changed in write.touches) if (!refresh(changed)) return
                _writes.update { it - write }
                saveOutbox()
            }
        }

    /** Back in front, or back online. */
    suspend fun resume() {
        val session = session.value ?: return
        checkFit(session)
        send()
        tripId.value?.let { keep(it) }
    }

    fun retry() {
        scope.launch { resume() }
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
        resume()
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
        _writes.value = emptyList()
        saveOutbox()
        copiesLoaded.value = emptyMap()
        withContext(Dispatchers.IO) { copies.clear() }
    }

    private fun readSession() =
        prefs.getString(SESSION, null)?.let { runCatching { json.decodeFromString<Session>(it) }.getOrNull() }

    companion object {
        private const val TAG = "Travelog"
        private const val SESSION = "session"
        private const val SERVER = "server"
        private const val VERIFIER = "verifier"
        private const val TRIP = "trip"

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
