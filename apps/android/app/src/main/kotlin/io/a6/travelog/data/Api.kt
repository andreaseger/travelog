package io.a6.travelog.data

import android.os.Build
import io.a6.travelog.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

/** The API this app was written for, see apps/server/src/api-version.ts. */
const val APP_API = 1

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
            Request
                .Builder()
                .url("$server/api/$path")
                .method(method, (body?.toString() ?: "{}".takeIf { method == "POST" })?.toRequestBody(JSON_TYPE))
                .header("Accept", "application/json")
                // Shown in Settings under "Signed in on".
                .header("User-Agent", USER_AGENT)
                // Sign-in checks where a request with a cookie comes from.
                .header("Origin", server)
        cookie?.let { request.header("Cookie", it) }
        idempotencyKey?.let { request.header("Idempotency-Key", it) }
        return withContext(Dispatchers.IO) {
            client.newCall(request.build()).execute().use { response ->
                val text = response.body?.string().orEmpty()
                val isJson = response.body?.contentType()?.subtype == "json"
                if (!response.isSuccessful) {
                    throw HttpError(
                        response.code,
                        messageOf(text.takeIf { isJson }) ?: throw NotTravelog(response.code),
                    )
                }
                if (!isJson && response.code != 204) throw NotTravelog(response.code)
                val session = response.headers("Set-Cookie").firstOrNull { "session_token=" in it }
                Answer(text, session?.substringBefore(';'))
            }
        }
    }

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
