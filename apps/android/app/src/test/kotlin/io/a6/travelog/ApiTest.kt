package io.a6.travelog

import io.a6.travelog.data.Api
import io.a6.travelog.data.HttpError
import io.a6.travelog.data.NotTravelog
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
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
        runBlocking { Api().send("http://localhost:${socket.localPort}", "DELETE", "x", cookie = "secret") }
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
}
