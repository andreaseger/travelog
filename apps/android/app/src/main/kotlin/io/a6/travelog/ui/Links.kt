package io.a6.travelog.ui

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.core.net.toUri
import io.a6.travelog.data.Segment
import io.a6.travelog.rules.LatLng
import io.a6.travelog.rules.googleSpot

// Travelog plans; finding the way is Google Maps' job. These addresses open its app when it is there.

fun directionsLink(
    name: String,
    at: LatLng?,
    placeRef: String? = null,
    mode: String? = null,
): Uri =
    "https://www.google.com/maps/dir/"
        .toUri()
        .buildUpon()
        .appendQueryParameter("api", "1")
        .appendQueryParameter("destination", spot(name, at, placeRef))
        .apply {
            googleId(placeRef)?.let { appendQueryParameter("destination_place_id", it) }
            when (mode) {
                "walk" -> "walking"
                "transit" -> "transit"
                "taxi", "car" -> "driving"
                else -> null
            }?.let { appendQueryParameter("travelmode", it) }
        }.build()

fun placeLink(
    name: String,
    at: LatLng?,
    placeRef: String? = null,
): Uri =
    "https://www.google.com/maps/search/"
        .toUri()
        .buildUpon()
        .appendQueryParameter("api", "1")
        .appendQueryParameter("query", spot(name, at, placeRef))
        .apply { googleId(placeRef)?.let { appendQueryParameter("query_place_id", it) } }
        .build()

private fun spot(
    name: String,
    at: LatLng?,
    placeRef: String?,
) = at?.let { googleSpot(it, placeRef) } ?: name

private fun googleId(ref: String?) = ref?.takeIf { it.startsWith("google:") }?.removePrefix("google:")

fun Context.open(link: Uri) {
    try {
        startActivity(Intent(Intent.ACTION_VIEW, link))
    } catch (_: ActivityNotFoundException) {
        Toast.makeText(this, "No app opens this link", Toast.LENGTH_LONG).show()
    }
}

/** Android itself says that it was copied. */
fun Context.copy(
    label: String,
    text: String,
) = getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText(label, text))

/** The way to where a ride leaves. */
fun stationLink(segment: Segment) =
    directionsLink(segment.fromName, spotOf(segment.fromLat, segment.fromLng), mode = "transit")
