package io.a6.travelog.data

import android.util.AtomicFile
import kotlinx.serialization.builtins.ListSerializer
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

/** The changes the server doesn't have yet, in the order they were made. */
class Outbox(
    file: File,
) {
    private val file = AtomicFile(file)

    fun read(): List<Write> =
        file.readTextOrNull()?.let { runCatching { json.decodeFromString(WRITES, it) }.getOrNull() }.orEmpty()

    fun write(writes: List<Write>) = file.writeText(json.encodeToString(WRITES, writes))

    private companion object {
        val WRITES = ListSerializer(Write.serializer())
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
