package io.a6.travelog.data

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.util.Log
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException

/** A Document on its way to the phone, or why it isn't here. */
data class Opening(
    val id: String,
    /** In percent; null when the server didn't say how big it is. */
    val progress: Int? = null,
    val problem: String? = null,
)

/**
 * Fetches the file of a Document and hands it to an app that shows it. It stays in the cache, where Android
 * may delete it at any time, until signing out or until its link is taken away (ADR 0008).
 */
class DocumentFiles(
    private val context: Context,
    private val scope: CoroutineScope,
    private val api: Api,
    /** Hears the status of a refused request, such as 401. */
    private val onRefused: (Session, Int) -> Unit,
) {
    private val folder = File(context.cacheDir, "documents")
    private var download: Job? = null

    private val _opening = MutableStateFlow<Opening?>(null)
    val opening: StateFlow<Opening?> = _opening

    /** The one tapped last is the one to open. */
    fun open(
        session: Session,
        tripId: String,
        document: Document,
    ) {
        if (_opening.value?.let { it.id == document.id && it.problem == null } == true) return
        download?.cancel()
        val file = File(File(File(folder, tripId), document.id), fileName(document.title, extensionOf(document.mime)))
        _opening.value = Opening(document.id)
        download =
            scope.launch {
                val problem =
                    try {
                        fetch(session, tripId, document, file)
                        show(file, document)
                    } catch (e: IOException) {
                        Log.i(TAG, "No file: $e")
                        "It couldn't be downloaded. This needs a connection; try again."
                    } catch (e: HttpError) {
                        ensureActive()
                        onRefused(session, e.status)
                        e.message
                    }
                // Signed out or another one tapped meanwhile.
                ensureActive()
                _opening.value = problem?.let { Opening(document.id, problem = it) }
            }
    }

    private suspend fun fetch(
        session: Session,
        tripId: String,
        document: Document,
        file: File,
    ) = withContext(Dispatchers.IO) {
        if (file.exists()) return@withContext
        file.parentFile?.mkdirs()
        // Only a whole one gets the name, and one that was given up may still be writing its own.
        val part = File.createTempFile("document", ".part", folder)
        val isFile = { type: String? -> type != null && type !in PAGES }
        try {
            api.download(session.server, Paths.file(tripId, document.id), session.cookie, part, isFile) { bytes ->
                val size = document.size ?: return@download
                _opening.value = Opening(document.id, (bytes * 100 / size.coerceAtLeast(1)).toInt().coerceAtMost(100))
            }
            if (!part.renameTo(file)) throw IOException("Can't keep it")
        } finally {
            part.delete()
        }
    }

    /** Null when an app has it, or why none does. */
    private fun show(
        file: File,
        document: Document,
    ): String? {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.updates", file)
        val intent =
            Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, document.mime)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        return try {
            context.startActivity(intent)
            null
        } catch (e: ActivityNotFoundException) {
            Log.i(TAG, "No viewer for ${document.mime}: $e")
            "No app on this phone shows this kind of file."
        }
    }

    /** Its row is gone, and with it why it didn't work. */
    fun forgetProblem(id: String) {
        _opening.update { if (it?.id == id && it.problem != null) null else it }
    }

    /** Deletes the files of Documents a Trip doesn't have any more; all of them when it has none. */
    suspend fun keepOnly(
        tripId: String,
        ids: Set<String>,
    ) = deleteOthers(File(folder, tripId), ids)

    /** The same for Trips the user isn't in any more. */
    suspend fun keepOnlyTrips(ids: Set<String>) = deleteOthers(folder, ids)

    private suspend fun deleteOthers(
        folder: File,
        names: Set<String>,
    ) = withContext(Dispatchers.IO) {
        for (file in folder.listFiles { it.isDirectory && it.name !in names }.orEmpty()) file.deleteRecursively()
    }

    suspend fun clear() {
        download?.cancel()
        _opening.value = null
        withContext(Dispatchers.IO) { folder.deleteRecursively() }
    }

    companion object {
        private const val TAG = "Travelog"

        /** What a proxy or a Wi-Fi's start page answers with; the server says "octet-stream" for such a file. */
        private val PAGES = setOf("text/html", "application/json")

        private fun extensionOf(mime: String) = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime)

        /** The title as a file may be called: other apps show it. */
        fun fileName(
            title: String,
            extension: String?,
        ): String {
            val name =
                title
                    .replace(Regex("""[\\/:*?"<>|\p{Cntrl}\s]+"""), " ")
                    .trim(' ', '.')
                    .take(60)
                    .ifEmpty { "Document" }
            return if (extension == null ||
                name.endsWith(".$extension", ignoreCase = true)
            ) {
                name
            } else {
                "$name.$extension"
            }
        }
    }
}
