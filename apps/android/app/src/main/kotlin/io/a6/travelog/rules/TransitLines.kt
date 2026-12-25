package io.a6.travelog.rules

import io.a6.travelog.data.TransitLine
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import java.util.Locale
import kotlin.math.pow
import kotlin.math.roundToInt

// Lines keep the colour of their signs, as far as it can be seen on the map's ground. The same as in
// apps/web/src/map/transit.ts.

/** Colours as the server and the map's style write them: `#rrggbb`. */
private fun rgb(hex: String) = listOf(1, 3, 5).map { hex.substring(it, it + 2).toInt(16) }

private fun luminance(colour: String): Double {
    val (r, g, b) =
        rgb(colour).map {
            val s = it / 255.0
            if (s <= 0.04045) s / 12.92 else ((s + 0.055) / 1.055).pow(2.4)
        }
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** The contrast of two colours, 1 to 21 (WCAG). */
fun contrast(
    a: String,
    b: String,
): Double {
    val (low, high) = listOf(luminance(a), luminance(b)).sorted()
    return (high + 0.05) / (low + 0.05)
}

/** A line has to stand out from the ground, but is no text. */
private const val ENOUGH = 2.0

/** The colour, mixed with ink until it shows on the ground: yellow on light, navy on dark. */
fun visibleOn(
    colour: String,
    ground: String,
    ink: String,
): String {
    val from = rgb(colour)
    val to = rgb(ink)
    for (step in 0 until 20) {
        val mixed = from.zip(to) { a, b -> (a + (b - a) * step / 20.0).roundToInt() }
        val hex = "#%02x%02x%02x".format(Locale.ROOT, mixed[0], mixed[1], mixed[2])
        if (contrast(hex, ground) >= ENOUGH) return hex
    }
    return ink
}

/** What the map's style draws: one feature per line, with its colour and that of the ref on it. */
fun transitGeoJson(
    lines: List<TransitLine>,
    land: String,
    ink: String,
    muted: String,
): JsonObject =
    buildJsonObject {
        put("type", "FeatureCollection")
        putJsonArray("features") {
            for (line in lines) {
                val own = line.colour?.let { visibleOn(it, land, ink) } ?: muted
                val (white, black) = "#ffffff" to "#111111"
                addJsonObject {
                    put("type", "Feature")
                    putJsonObject("properties") {
                        put("ref", line.ref.orEmpty())
                        put("colour", own)
                        put("onIt", if (contrast(own, white) >= contrast(own, black)) white else black)
                    }
                    putJsonObject("geometry") {
                        put("type", "MultiLineString")
                        put("coordinates", line.paths)
                    }
                }
            }
        }
    }
