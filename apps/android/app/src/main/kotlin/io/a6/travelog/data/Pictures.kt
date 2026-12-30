package io.a6.travelog.data

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.Log
import android.util.LruCache
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Cache
import okhttp3.HttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit

/**
 * Loads pictures from Unsplash's own address, as it asks for. What was seen before is there offline for as
 * long as Unsplash lets it be kept. A client of its own: the session is for no other host.
 */
class Pictures(
    folder: File,
) {
    private val client =
        OkHttpClient
            .Builder()
            .connectTimeout(8, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .cache(Cache(folder, DISK_BYTES))
            .build()

    private val loaded =
        object : LruCache<HttpUrl, Bitmap>(MEMORY_BYTES) {
            override fun sizeOf(
                key: HttpUrl,
                value: Bitmap,
            ) = value.allocationByteCount
        }

    /** What is in memory, to show at once. */
    fun loaded(url: HttpUrl): Bitmap? = loaded.get(url)

    /** Null when it can't be had: its colour stands in for it. */
    suspend fun load(url: HttpUrl): Bitmap? =
        loaded(url) ?: withContext(Dispatchers.IO) {
            val request =
                Request
                    .Builder()
                    .url(url)
                    .header("Accept", "image/webp,image/*")
                    .build()
            try {
                client.newCall(request).execute().use { response ->
                    if (!response.isSuccessful) return@use null
                    val bytes = response.body?.bytes() ?: return@use null
                    BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                }
            } catch (e: IOException) {
                Log.i("Travelog", "No picture: $e")
                null
            }?.also { loaded.put(url, it) }
        }

    suspend fun clear() {
        loaded.evictAll()
        withContext(Dispatchers.IO) { runCatching { client.cache?.evictAll() } }
    }

    private companion object {
        const val DISK_BYTES = 50L * 1024 * 1024
        const val MEMORY_BYTES = 32 * 1024 * 1024
    }
}
