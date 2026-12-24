package io.a6.travelog

import io.a6.travelog.data.Api
import io.a6.travelog.data.HttpError
import io.a6.travelog.data.NotTravelog
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.File
import java.net.ServerSocket
import kotlin.concurrent.thread

/** Between the app and the server may be a proxy with a sign-in page, a gateway or a hotel's Wi-Fi. */
class ApiTest {
    private val html = "<html>Sign in</html>"

    /** Sends a change to something that answers with this once. */
    private fun send(
        status: String,
        type: String,
        body: String,
        header: String = "X: y",
    ) = answering(status, type, body, header) { Api().send(it, "DELETE", "x", cookie = "secret") }

    private fun <T> answering(
        status: String,
        type: String,
        body: String,
        header: String = "X: y",
        ask: suspend (server: String) -> T,
    ) = ServerSocket(0).use { socket ->
        thread {
            socket.accept().use { client ->
                val input = client.getInputStream().bufferedReader()
                while (input.readLine().isNotEmpty()) Unit
                client.getOutputStream().write(
                    (
                        "HTTP/1.1 $status\r\nContent-Type: $type\r\n$header\r\nConnection: close\r\n" +
                            "Content-Length: ${body.length}\r\n\r\n$body"
                    ).encodeToByteArray(),
                )
            }
        }
        runBlocking { ask("http://localhost:${socket.localPort}") }
    }

    @Test
    fun `only Travelog's own answers count`() {
        assertEquals("[]", send("200 OK", "application/json", "[]").body)
        assertThrows(NotTravelog::class.java) { send("200 OK", "text/html", html) }
        assertThrows(NotTravelog::class.java) { send("404 Not Found", "text/plain", "404 page not found") }
        assertThrows(NotTravelog::class.java) { send("502 Bad Gateway", "application/json", """{"status":502}""") }
        val refused =
            assertThrows(HttpError::class.java) {
                send("404 Not Found", "application/json", """{"error":"Entry not found"}""")
            }
        assertEquals("Entry not found", refused.message)
    }

    @Test
    fun `the cookie never follows a redirect`() {
        ServerSocket(0).use { other ->
            other.soTimeout = 200
            assertThrows(NotTravelog::class.java) {
                send("302 Found", "text/html", html, "Location: http://localhost:${other.localPort}/login")
            }
            assertThrows(java.net.SocketTimeoutException::class.java) { other.accept() }
        }
    }

    @Test
    fun `an update is downloaded whole, and nothing else in its place`() {
        val file = File.createTempFile("travelog", ".apk").apply { deleteOnExit() }
        val told = mutableListOf<Long>()

        fun download(
            status: String,
            type: String,
            body: String,
        ) = answering(status, type, body) {
            Api()
                .download(
                    it,
                    "x",
                    "secret",
                    file,
                    { found -> found == "application/vnd.android.package-archive" },
                    told::add,
                )
        }
        val sha256 = download("200 OK", "application/vnd.android.package-archive", "apk")
        assertEquals("apk", file.readText())
        assertEquals(3L, told.last())
        assertEquals("dd37c2d7274f7ea982cb83390c36918fee9ce8889073c44b68cdc00bdb8c3e04", sha256)
        assertThrows(NotTravelog::class.java) { download("200 OK", "text/html", html) }
        val gone = """{"error":"There is no app to download"}"""
        val refused = assertThrows(HttpError::class.java) { download("404 Not Found", "application/json", gone) }
        assertEquals("There is no app to download", refused.message)
    }
}
