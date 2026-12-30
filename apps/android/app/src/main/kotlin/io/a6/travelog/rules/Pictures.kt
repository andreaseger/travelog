package io.a6.travelog.rules

import io.a6.travelog.data.Destination
import io.a6.travelog.data.Overview
import io.a6.travelog.data.Picture
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import java.util.IllformedLocaleException
import java.util.Locale

// The same as packages/domain/src/rules/pictures.ts and the web's features/pictures/searches.ts.

/**
 * The address of a size of the picture, in pixels of the screen. What the address says already has to stay:
 * Unsplash counts by it.
 */
fun Picture.urlAt(
    width: Int,
    height: Int,
): HttpUrl? =
    url
        .toHttpUrlOrNull()
        ?.newBuilder()
        ?.setQueryParameter("w", "$width")
        ?.setQueryParameter("h", "$height")
        ?.setQueryParameter("fit", "crop")
        ?.setQueryParameter("crop", "entropy")
        ?.setQueryParameter("auto", "format")
        ?.setQueryParameter("q", "75")
        ?.build()

/** A link to Unsplash says where it comes from. */
fun unsplashLink(address: String): String =
    address
        .toHttpUrlOrNull()
        ?.newBuilder()
        ?.setQueryParameter("utm_source", "travelog")
        ?.setQueryParameter("utm_medium", "referral")
        ?.build()
        ?.toString() ?: address

private fun countryName(code: String?): String? {
    if (code.isNullOrBlank()) return null
    return try {
        val name =
            Locale
                .Builder()
                .setRegion(code)
                .build()
                .getDisplayCountry(Locale.ENGLISH)
        name.takeIf { it != code }
    } catch (_: IllformedLocaleException) {
        null
    }
}

/** Each once, without the empty ones. */
private fun each(words: List<String?>) = words.mapNotNull { it?.trim()?.ifEmpty { null } }.distinct()

/** Its countries and cities; what the Trip is called says less than where it goes. */
fun Overview.pictureSearches(): List<String> {
    val visited = stops.mapNotNull(::destinationOf)
    return each(visited.map { countryName(it.countryCode) } + visited.map { it.name } + trip.name)
}

fun Destination.pictureSearches(): List<String> {
    val country = countryName(countryCode)
    return each(listOf(name, country?.let { "$name $it" }, country))
}

/** Its Visits in their order, then the city, then what the day is called. */
fun daySearches(
    visits: List<String>,
    city: String?,
    title: String?,
) = each(visits + city + title)

/** Its name alone, with the city for one that many places have, and the city. */
fun placeSearches(
    name: String,
    city: String?,
) = each(listOf(name, city?.takeIf { it !in name }?.let { "$name $it" }, city))
