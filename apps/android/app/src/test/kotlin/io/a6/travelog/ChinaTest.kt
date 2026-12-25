package io.a6.travelog

import io.a6.travelog.rules.LatLng
import io.a6.travelog.rules.googleSpot
import org.junit.Assert.assertEquals
import org.junit.Test

/** The same places as in packages/domain/test/rules/china.test.ts. */
class ChinaTest {
    @Test
    fun `a spot in mainland China is shifted for Google's map, up to the border`() {
        assertEquals("31.239947,121.499710", googleSpot(LatLng(31.2419464, 121.4952604), "osm:W1"))
        assertEquals("34.259425,108.946998", googleSpot(LatLng(34.2610119, 108.9423419)))
        // Futian port in Shenzhen, Gongbei port in Zhuhai
        assertEquals("22.515233,114.067848", googleSpot(LatLng(22.5179435, 114.0627302)))
        assertEquals("22.215623,113.554016", googleSpot(LatLng(22.2185803, 113.5489252)))
    }

    @Test
    fun `other places and Google's own keep their coordinates`() {
        val lowu = LatLng(22.5288679, 114.1131409)
        val macau = LatLng(22.197457, 113.5408602)
        val kinmen = LatLng(24.4342, 118.3171)
        for (at in listOf(lowu, macau, kinmen)) assertEquals("${at.lat},${at.lng}", googleSpot(at))
        assertEquals("31.2397,121.4998", googleSpot(LatLng(31.2397, 121.4998), "google:ChIJ1"))
    }
}
