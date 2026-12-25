package io.a6.travelog.rules

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.util.Locale
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

// Google's street map of mainland China is shifted (GCJ-02), and links to it have to be too, as in
// packages/domain/src/rules/china.ts, which says more. Its script writes the outline for both.

@Serializable
private class Outline(
    val mainland: String,
    val except: List<String>,
)

private class Rings(
    val mainland: List<LatLng>,
    val except: List<List<LatLng>>,
)

private val rings by lazy {
    val text = LatLng::class.java.getResource("/china-outline.json")!!.readText()
    Json.decodeFromString<Outline>(text).run { Rings(decode(mainland), except.map(::decode)) }
}

/** Google's polyline encoding with four decimals, latitude first. */
private fun decode(text: String): List<LatLng> {
    var at = 0

    fun next(): Int {
        var value = 0
        var shift = 0
        do {
            val byte = text[at++].code - 63
            value = value or ((byte and 31) shl shift)
            shift += 5
        } while (byte >= 32)
        return if (value and 1 == 1) (value shr 1).inv() else value shr 1
    }
    var lat = 0
    var lng = 0
    return buildList {
        while (at < text.length) {
            lat += next()
            lng += next()
            add(LatLng(lat / 1e4, lng / 1e4))
        }
    }
}

private fun List<LatLng>.surrounds(at: LatLng): Boolean {
    var within = false
    var b = last()
    for (a in this) {
        if (a.lat > at.lat != b.lat > at.lat &&
            at.lng < (b.lng - a.lng) * (at.lat - a.lat) / (b.lat - a.lat) + a.lng
        ) {
            within = !within
        }
        b = a
    }
    return within
}

fun isInMainlandChina(at: LatLng) =
    at.lat in 17.0..54.0 &&
        at.lng in 73.0..136.0 &&
        rings.mainland.surrounds(at) &&
        rings.except.none { it.surrounds(at) }

private const val AXIS = 6_378_245.0
private const val ECCENTRICITY = 0.006693421622965943

private fun wave(v: Double) = sin(v * PI)

/** WGS-84 to GCJ-02. Only right in mainland China. */
fun toGcj02(at: LatLng): LatLng {
    val x = at.lng - 105
    val y = at.lat - 35
    val common = 0.1 * x * y + (20 * wave(6 * x) + 20 * wave(2 * x)) * 2 / 3
    val root = sqrt(abs(x))
    val north =
        -100 + 2 * x + 3 * y + 0.2 * y * y + 0.2 * root + common +
            (20 * wave(y) + 40 * wave(y / 3) + 160 * wave(y / 12) + 320 * wave(y / 30)) * 2 / 3
    val east =
        300 + x + 2 * y + 0.1 * x * x + 0.1 * root + common +
            (20 * wave(x) + 40 * wave(x / 3) + 150 * wave(x / 12) + 300 * wave(x / 30)) * 2 / 3
    val radians = Math.toRadians(at.lat)
    val curve = 1 - ECCENTRICITY * sin(radians).pow(2)
    val meridian = AXIS * (1 - ECCENTRICITY) / curve.pow(1.5)
    val parallel = AXIS / sqrt(curve) * cos(radians)
    return LatLng(at.lat + Math.toDegrees(north / meridian), at.lng + Math.toDegrees(east / parallel))
}

/** Where a place is on Google's street map. Google's own places come with shifted coordinates. */
fun googleSpot(
    at: LatLng,
    placeRef: String? = null,
): String {
    if (placeRef?.startsWith("google:") == true || !isInMainlandChina(at)) return "${at.lat},${at.lng}"
    return toGcj02(at).run { String.format(Locale.ROOT, "%.6f,%.6f", lat, lng) }
}
