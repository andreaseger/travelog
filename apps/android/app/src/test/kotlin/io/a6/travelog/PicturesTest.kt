package io.a6.travelog

import io.a6.travelog.data.Overview
import io.a6.travelog.data.Picture
import io.a6.travelog.data.json
import io.a6.travelog.rules.daySearches
import io.a6.travelog.rules.pictureSearches
import io.a6.travelog.rules.placeSearches
import io.a6.travelog.rules.unsplashLink
import io.a6.travelog.rules.urlAt
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PicturesTest {
    private val picture =
        Picture("p", "https://images.unsplash.com/photo-1?ixid=made-up&w=9", "page", null, null, "Mina", "profile")

    @Test
    fun `a size of a picture keeps what Unsplash counts by`() {
        val url = checkNotNull(picture.urlAt(1080, 440))
        assertEquals("made-up", url.queryParameter("ixid"))
        assertEquals(listOf("1080"), url.queryParameterValues("w"))
        assertEquals("440", url.queryParameter("h"))
        assertNull(picture.copy(url = "no address").urlAt(1, 1))
        assertEquals(
            "https://unsplash.com/@mina?utm_source=travelog&utm_medium=referral",
            unsplashLink("https://unsplash.com/@mina"),
        )
    }

    @Test
    fun `a search starts with where it is, each once`() {
        val examples = checkNotNull(javaClass.getResource("/trip.json")).readText()
        val trip = json.decodeFromString<List<Overview>>(examples).first()
        val busan = trip.destinations.first()
        val there = trip.copy(stops = listOf(trip.stops.first().copy(destinationId = busan.id)))
        assertEquals(listOf("South Korea", "Busan", "Korea → Japan"), there.pictureSearches())
        assertEquals(listOf("Busan", "Busan South Korea", "South Korea"), busan.pictureSearches())
        assertEquals(listOf("Busan"), busan.copy(countryCode = "?").pictureSearches())
        assertEquals(listOf("Temple", "Busan"), daySearches(listOf("Temple", "Temple"), "Busan", " "))
        assertEquals(listOf("Temple", "Temple Busan", "Busan"), placeSearches("Temple", "Busan"))
        assertEquals(listOf("Busan Tower", "Busan"), placeSearches("Busan Tower", "Busan"))
    }
}
