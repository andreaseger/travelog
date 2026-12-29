package io.a6.travelog.data

import android.content.Context
import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import java.io.IOException

/** How old the high-speed railways on this phone's maps are. */
data class RailState(
    /** An ISO time. */
    val fetchedAt: String,
    /** The server is fetching newer ones, or they are on their way here. */
    val updating: Boolean = false,
    val problem: String? = null,
)

/**
 * The world's high-speed railways on the map. The app comes with them; when the server has newer ones,
 * because somebody had it fetch them, they are downloaded and used by every map opened after that.
 */
class HighSpeedRail(
    private val context: Context,
    private val scope: CoroutineScope,
    private val api: Api,
    /** Hears the status of a refused request, such as 401. */
    private val onRefused: (Session, Int) -> Unit,
) {
    private var job: Job? = null
    private val _state = MutableStateFlow(RailState(dateOf(context)))
    val state: StateFlow<RailState> = _state

    /** Looks for newer ones on the server, quietly. */
    fun check(session: Session) {
        if (job?.isActive == true) return
        job =
            scope.launch {
                // No connection, or a server from before there was this: what is here stays.
                attempt(session, quiet = true) { api.get(session.server, Paths.HIGH_SPEED_RAIL, session.cookie) }
            }
    }

    /** Has the server fetch newer ones, and gets them once it is done. */
    fun update(session: Session) {
        job?.cancel()
        _state.update { it.copy(updating = true, problem = null) }
        job =
            scope.launch {
                attempt(session, quiet = false) {
                    api.send(session.server, "POST", Paths.HIGH_SPEED_RAIL, cookie = session.cookie)
                }
            }
    }

    fun stop() {
        job?.cancel()
        _state.update { it.copy(updating = false, problem = null) }
    }

    private suspend fun attempt(
        session: Session,
        quiet: Boolean,
        first: suspend () -> Answer,
    ) {
        val problem =
            try {
                follow(session, json.decodeFromString(first().body))
            } catch (e: IOException) {
                Log.i(TAG, "High-speed railways: $e")
                "No connection. Try again.".takeUnless { quiet }
            } catch (e: HttpError) {
                scope.ensureActive()
                if (!quiet) onRefused(session, e.status)
                e.message.takeUnless { quiet || e.status == 401 }
            } catch (e: SerializationException) {
                Log.w(TAG, "High-speed railways", e)
                "The server answered with something else than expected.".takeUnless { quiet }
            }
        _state.update { it.copy(updating = false, problem = problem) }
    }

    /** Waits until the server is done, and downloads what it then has. Returns why that failed. */
    private suspend fun follow(
        session: Session,
        said: HighSpeedRailStatus,
    ): String? {
        var status = said
        while (status.updating) {
            _state.update { it.copy(updating = true, problem = null) }
            delay(POLL_MS)
            status = json.decodeFromString(api.get(session.server, Paths.HIGH_SPEED_RAIL, session.cookie).body)
        }
        val newer = status.fetchedAt?.takeIf { it > dateOf(context) } ?: return status.problem
        withContext(Dispatchers.IO) {
            val folder = folder(context).apply { mkdirs() }
            // Whole or not at all: a map may be drawn meanwhile.
            val part = File(folder, "part")
            api.download(session.server, "${Paths.HIGH_SPEED_LINES}?of=$newer", session.cookie, part, {
                it == "application/json"
            }) {}
            if (!part.renameTo(File(folder, newer + JSON))) throw IOException("Can't keep the railways")
            folder.listFiles()?.filter { it.name != newer + JSON }?.forEach(File::delete)
        }
        _state.update { it.copy(fetchedAt = newer) }
        return status.problem
    }

    companion object {
        private const val TAG = "Travelog"
        private const val POLL_MS = 5000L
        private const val JSON = ".json"

        /** The app's own copy, as the styles from the web name it. */
        const val SHIPPED = "asset://high-speed-rail.json"

        private fun folder(context: Context) = File(context.filesDir, "high-speed-rail")

        private fun shippedDate(context: Context): String =
            context.assets
                .open("high-speed-rail-date.json")
                .reader()
                .use { json.parseToJsonElement(it.readText()) }
                .jsonObject
                .getValue("fetchedAt")
                .jsonPrimitive.content

        /** The server's copy, unless the app has come with a newer one since. */
        private fun downloaded(context: Context): File? =
            folder(context)
                .listFiles()
                ?.filter { it.name.endsWith(JSON) }
                ?.maxByOrNull { it.name }
                ?.takeIf { it.name.removeSuffix(JSON) > shippedDate(context) }

        private fun dateOf(context: Context) = downloaded(context)?.name?.removeSuffix(JSON) ?: shippedDate(context)

        /** Where a map finds the railways. */
        fun source(context: Context): String = downloaded(context)?.let { "file://${it.path}" } ?: SHIPPED
    }
}
