package io.a6.travelog.data

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.content.FileProvider
import io.a6.travelog.BuildConfig
import io.a6.travelog.rules.isNewer
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerializationException
import java.io.File
import java.io.IOException

/** A newer version of this app, and how far it is on its way to the phone. */
data class Update(
    val release: Release,
    /** Downloaded so far, in percent; null when it isn't being downloaded. */
    val progress: Int? = null,
    /** The APK, once it is here. */
    val apk: File? = null,
    val problem: String? = null,
)

/**
 * Updates of the app itself, which come through the server. Android asks before it installs one, and takes
 * only an APK signed with the same key as this one.
 */
class Updater(
    private val context: Context,
    private val scope: CoroutineScope,
    private val api: Api,
    /** Hears the status of a refused request, such as 401. */
    private val onRefused: (Session, Int) -> Unit,
) {
    private val folder = File(context.cacheDir, "updates")
    private var checking: Job? = null
    private var download: Job? = null

    private val _update = MutableStateFlow<Update?>(null)

    /** Null when there is none, as far as is known. */
    val update: StateFlow<Update?> = _update

    fun check(session: Session) {
        if (checking?.isActive == true) return
        checking =
            scope.launch {
                val latest =
                    try {
                        latest(session)
                    } catch (e: Exception) {
                        // No connection, a server from before there were updates, or one that can't say now:
                        // what is known stays.
                        if (e !is IOException && e !is HttpError && e !is IllegalArgumentException) throw e
                        Log.i(TAG, "No word on updates: $e")
                        return@launch
                    }
                ensureActive()
                if (download?.isActive == true) return@launch
                if (latest == null) {
                    _update.value = null
                    removeFiles()
                } else if (_update.value?.release != latest) {
                    _update.value = Update(latest)
                }
            }
    }

    /** The newest version when it is newer than this one. */
    private suspend fun latest(session: Session) =
        json
            .decodeFromString<AppUpdate>(api.get(session.server, Paths.UPDATE, session.cookie).body)
            .latest
            ?.takeIf { isNewer(it.version, BuildConfig.VERSION_NAME) }

    /** Downloads the update if it isn't here yet, and hands it to Android. */
    fun install(session: Session) {
        val wanted = _update.value ?: return
        if (download?.isActive == true) return
        // Android may empty the cache at any time.
        wanted.apk?.takeIf { it.exists() }?.let { return open(it) }
        _update.value = Update(wanted.release, progress = 0)
        download =
            scope.launch {
                val result =
                    try {
                        // The server gives out the newest one, which may be another by now.
                        val release = latest(session) ?: wanted.release
                        _update.value = Update(release, progress = 0)
                        Update(release, apk = fetch(session, release))
                    } catch (e: IOException) {
                        Log.w(TAG, "Update", e)
                        Update(wanted.release, problem = "The download stopped. Try again.")
                    } catch (e: HttpError) {
                        ensureActive()
                        onRefused(session, e.status)
                        // Signed out: the app says so by itself.
                        Update(wanted.release, problem = e.message.takeIf { e.status != 401 })
                    } catch (e: SerializationException) {
                        Log.w(TAG, "Update", e)
                        Update(wanted.release, problem = "The server answered with something else than expected.")
                    }
                // Signed out meanwhile.
                ensureActive()
                _update.value = result
                result.apk?.let(::open)
            }
    }

    private suspend fun fetch(
        session: Session,
        release: Release,
    ): File {
        val apk = File(folder, "travelog-${release.version}.apk")
        val sha256 =
            withContext(Dispatchers.IO) {
                folder.deleteRecursively()
                folder.mkdirs()
                api.download(session.server, Paths.APK, session.cookie, apk, { it == APK }) { bytes ->
                    val percent = (bytes * 100 / release.size.coerceAtLeast(1)).toInt().coerceAtMost(100)
                    _update.update { if (it?.progress == percent) it else it?.copy(progress = percent) }
                }
            }
        if (release.sha256 != null && sha256 != release.sha256) throw IOException("Not the APK that was announced")
        return apk
    }

    /** Android lets it through only while the app is in front. After that the button is still there. */
    private fun open(apk: File) {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.updates", apk)
        val intent =
            Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, APK)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(intent)
        } catch (e: ActivityNotFoundException) {
            Log.w(TAG, "Installer", e)
            _update.update { it?.copy(problem = "This phone doesn't let apps be installed") }
        }
    }

    suspend fun clear() {
        checking?.cancel()
        download?.cancel()
        _update.value = null
        removeFiles()
    }

    private suspend fun removeFiles() = withContext(Dispatchers.IO) { folder.deleteRecursively() }

    private companion object {
        const val TAG = "Travelog"
        const val APK = "application/vnd.android.package-archive"
    }
}
