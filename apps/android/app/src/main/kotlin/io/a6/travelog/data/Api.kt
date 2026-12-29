package io.a6.travelog.data

import android.os.Build
import io.a6.travelog.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

/** The API this app was written for, see apps/server/src/api-version.ts. */
const val APP_API = 2

val json =
    Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
    }

/** Travelog answered, but not with what was asked for. No answer at all is an [IOException]. */
class HttpError(
    val status: Int,
    message: String,
) : Exception(message) {
    /** Signed out, too many requests, or the server is in trouble: the same may work later. */
    val passes get() = status == 401 || status == 429 || status >= 500
}

/**
 * Something else answered in Travelog's place, such as the sign-in page of a proxy, a Wi-Fi's start page or a
 * gateway without a server behind it. That says nothing about a change or a copy, so it counts as no answer.
 */
class NotTravelog(
    status: Int,
) : IOException("Not an answer of Travelog ($status)")

/** Where to ask, and as whom. */
@Serializable
data class Session(
    /** Such as `https://travelog.example.com`, without a slash at the end. */
    val server: String,
    /** The session cookie as `name=value`. */
    val cookie: String,
    val user: User,
)

class Answer(
    val body: String,
    /** The session cookie it set. */
    val cookie: String?,
)

class Api {
    private val client =
        OkHttpClient
            .Builder()
            // Out and about a connection often is there in name only: say so soon.
            .connectTimeout(8, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            // Travelog never redirects the API, and the cookie is for no other host.
            .followRedirects(false)
            .followSslRedirects(false)
            .build()

    suspend fun get(
        server: String,
        path: String,
        cookie: String? = null,
    ) = send(server, "GET", path, cookie = cookie)

    suspend fun send(
        server: String,
        method: String,
        path: String,
        body: JsonElement? = null,
        cookie: String? = null,
        idempotencyKey: String? = null,
    ): Answer {
        val request =
            request(server, path, cookie)
                .method(method, (body?.toString() ?: "{}".takeIf { method == "POST" })?.toRequestBody(JSON_TYPE))
                .header("Accept", "application/json")
        idempotencyKey?.let { request.header("Idempotency-Key", it) }
        return withContext(Dispatchers.IO) {
            client.newCall(request.build()).execute().use { response ->
                val text = response.body?.string().orEmpty()
                val isJson = response.body?.contentType()?.subtype == "json"
                if (!response.isSuccessful) throw problemOf(response.code, text.takeIf { isJson })
                if (!isJson && response.code != 204) throw NotTravelog(response.code)
                val session = response.headers("Set-Cookie").firstOrNull { "session_token=" in it }
                Answer(text, session?.substringBefore(';'))
            }
        }
    }

    /** Writes a file of the server into [file], tells how many bytes there are so far, and returns its SHA-256. */
    suspend fun download(
        server: String,
        path: String,
        cookie: String,
        file: File,
        /** Whether it may be of this type, such as `application/pdf`. */
        isExpected: (String?) -> Boolean,
        onBytes: (Long) -> Unit,
    ): String =
        withContext(Dispatchers.IO) {
            client.newCall(request(server, path, cookie).build()).execute().use { response ->
                val body = response.body ?: throw NotTravelog(response.code)
                val type = body.contentType()?.run { "$type/$subtype" }
                if (!response.isSuccessful) {
                    throw problemOf(response.code, body.string().takeIf { type == "application/json" })
                }
                if (!isExpected(type)) throw NotTravelog(response.code)
                val digest = MessageDigest.getInstance("SHA-256")
                file.outputStream().use { out ->
                    val input = body.byteStream()
                    val buffer = ByteArray(64 * 1024)
                    var total = 0L
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        // Signed out meanwhile.
                        ensureActive()
                        out.write(buffer, 0, read)
                        digest.update(buffer, 0, read)
                        total += read
                        onBytes(total)
                    }
                }
                digest.digest().joinToString("") { "%02x".format(it) }
            }
        }

    private fun request(
        server: String,
        path: String,
        cookie: String?,
    ) = Request
        .Builder()
        .url("$server/api/$path")
        // Shown in Settings under "Signed in on".
        .header("User-Agent", USER_AGENT)
        // Sign-in checks where a request with a cookie comes from.
        .header("Origin", server)
        .apply { cookie?.let { header("Cookie", it) } }

    private fun problemOf(
        status: Int,
        body: String?,
    ): Exception = messageOf(body)?.let { HttpError(status, it) } ?: NotTravelog(status)

    /** What went wrong in the server's words; null when they aren't Travelog's. */
    private fun messageOf(body: String?): String? {
        val error = body?.let { runCatching { json.decodeFromString<ErrorBody>(it) }.getOrNull() } ?: return null
        return error.text ?: "The server doesn't take it".takeIf { error.error != null }
    }

    @Serializable
    private data class ErrorBody(
        val error: JsonElement? = null,
        val message: String? = null,
    ) {
        val text get() = message ?: error?.toString()?.trim('"')?.takeUnless { it.startsWith("{") }
    }

    private companion object {
        val JSON_TYPE = "application/json".toMediaType()
        val USER_AGENT =
            "Travelog/${BuildConfig.VERSION_NAME} (Android ${Build.VERSION.RELEASE}; ${Build.MODEL})"
                .filter { it in ' '..'~' }
    }
}
