package io.a6.travelog.data

import android.util.AtomicFile
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import java.io.File
import java.io.FileNotFoundException

/** The server's last answers, a file each: what the screens show at once, and all they have offline. */
class Copies(
    private val dir: File,
) {
    init {
        dir.mkdirs()
    }

    @Synchronized
    fun read(path: String): String? = fileOf(path).readTextOrNull()

    @Synchronized
    fun write(
        path: String,
        text: String,
    ) = fileOf(path).writeText(text)

    /** When a copy was last fetched. */
    fun time(path: String): Long? = fileOf(path).baseFile.lastModified().takeIf { it > 0 }

    @Synchronized
    fun remove(path: String) = fileOf(path).delete()

    @Synchronized
    fun clear() {
        dir.listFiles()?.forEach { it.delete() }
    }

    private fun fileOf(path: String) = AtomicFile(File(dir, path.replace(Regex("[^A-Za-z0-9-]"), "_") + ".json"))
}

/** A change the server doesn't have: on its way, or [refused] with the reason. */
@Serializable
data class Kept(
    val write: Write,
    val refused: String? = null,
)

/** The changes on this phone only, in the order they were made. */
class Outbox(
    file: File,
) {
    private val file = AtomicFile(file)

    /** What this version of the app can't read stays in the file, for one that can. */
    var unreadable = emptyList<JsonElement>()
        private set

    fun read(): List<Kept> {
        val all =
            file
                .readTextOrNull()
                ?.let { runCatching { json.parseToJsonElement(it) as JsonArray }.getOrNull() }
                .orEmpty()
        val (read, rest) = all.map { it to readOne(it) }.partition { it.second != null }
        unreadable = rest.map { it.first }
        return read.mapNotNull { it.second }
    }

    fun write(kept: List<Kept>) =
        file.writeText(JsonArray(unreadable + kept.map { json.encodeToJsonElement(Kept.serializer(), it) }).toString())

    fun clear() {
        unreadable = emptyList()
        file.delete()
    }

    companion object {
        fun readOne(element: JsonElement): Kept? =
            runCatching { json.decodeFromJsonElement(Kept.serializer(), element) }.getOrNull()
    }
}

private fun AtomicFile.readTextOrNull() =
    try {
        readFully().decodeToString()
    } catch (_: FileNotFoundException) {
        null
    }

/** All of it or nothing, also when the app is stopped meanwhile. */
private fun AtomicFile.writeText(text: String) {
    val out = startWrite()
    try {
        out.write(text.encodeToByteArray())
        finishWrite(out)
    } catch (e: java.io.IOException) {
        failWrite(out)
        throw e
    }
}
