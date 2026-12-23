package io.a6.travelog.data

import java.net.URI
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64

/**
 * Signing in happens in the browser, where passkeys and links by email already work: the app opens
 * [signInPage] there with the hash of a secret only it knows, and trades the code that comes back
 * for a session of its own. See apps/server/src/auth/app-login.ts.
 */
object SignIn {
    private val base64 = Base64.getUrlEncoder().withoutPadding()

    fun newVerifier(): String = base64.encodeToString(ByteArray(32).also(SecureRandom()::nextBytes))

    fun challengeOf(verifier: String): String =
        base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(verifier.encodeToByteArray()))

    fun page(
        server: String,
        verifier: String,
        debug: Boolean,
    ) = "$server/login/app?challenge=${challengeOf(verifier)}${if (debug) "&build=debug" else ""}"

    /** `travelog.example.com/trips` → `https://travelog.example.com`; null when it is no address. */
    fun serverOf(
        typed: String,
        allowHttp: Boolean,
    ): String? {
        val text = typed.trim()
        val uri = runCatching { URI(if ("://" in text) text else "https://$text") }.getOrNull() ?: return null
        val host = uri.host?.lowercase() ?: return null
        if (uri.scheme != "https" && !(allowHttp && uri.scheme == "http")) return null
        return "${uri.scheme}://$host${if (uri.port > 0) ":${uri.port}" else ""}"
    }
}
