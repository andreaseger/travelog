package io.a6.travelog

import io.a6.travelog.data.MapLayers
import io.a6.travelog.data.MapStyle
import io.a6.travelog.data.TransitLine
import io.a6.travelog.data.json
import io.a6.travelog.rules.contrast
import io.a6.travelog.rules.transitGeoJson
import io.a6.travelog.rules.visibleOn
import io.a6.travelog.ui.DarkPalette
import io.a6.travelog.ui.LightPalette
import io.a6.travelog.ui.MapGround
import io.a6.travelog.ui.hex
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import java.io.File

/** The colours as in apps/web/src/map/transit.test.ts, and the styles the web's tests wrote. */
@RunWith(RobolectricTestRunner::class)
class MapLayersTest {
    private val paths = JsonArray(emptyList())

    @Test
    fun `a line keeps its colour unless the ground swallows it`() {
        assertEquals("#e5171f", visibleOn("#e5171f", "#ededed", "#111111"))
        for ((colour, land, ink) in listOf(
            Triple("#ffff00", "#ededed", "#111111"),
            Triple("#ffffff", "#ededed", "#111111"),
            Triple("#10069f", "#1f1f1f", "#ededed"),
        )) {
            val seen = visibleOn(colour, land, ink)
            assertNotEquals(colour, seen)
            assertTrue(contrast(seen, land) >= 2)
        }
    }

    @Test
    fun `a line without a colour is grey, and the ref can be read on every line`() {
        val lines =
            listOf("1" to null, "2" to "#ffcc00", null to "#522886").map { TransitLine(it.first, it.second, paths) }
        val drawn = transitGeoJson(lines, "#ededed", "#111111", "#5a5a5a")
        val all = drawn.getValue("features").jsonArray.map { it.jsonObject.getValue("properties").jsonObject }

        fun JsonObject.text(key: String) = getValue(key).jsonPrimitive.content
        assertEquals("1 #5a5a5a #ffffff", all[0].run { "${text("ref")} ${text("colour")} ${text("onIt")}" })
        assertEquals("", all[2].text("ref"))
        for (it in all) assertTrue(contrast(it.text("colour"), it.text("onIt")) > 4.5)
    }

    @Test
    fun `a still picture does without the hills, and only without them`() {
        val layers = MapLayers(MapStyle.OUTDOORS, transport = true)
        val ground = MapGround(LightPalette.on(layers), layers, listOf(TransitLine("L", "#c8102e", paths)))

        fun MapGround.drawn() =
            json.parseToJsonElement(style(RuntimeEnvironment.getApplication())).jsonObject.let { style ->
                style.getValue("sources").jsonObject.keys to
                    style.getValue("layers").jsonArray.map {
                        it.jsonObject
                            .getValue("id")
                            .jsonPrimitive.content
                    }
            }
        val (sources, all) = ground.drawn()
        val (still, fewer) = ground.withoutHills().drawn()
        assertEquals(setOf("hills"), sources - still)
        assertEquals(all - "hills", fewer)
        assertTrue("hills" in all)
    }

    @Test
    fun `newer high-speed railways from the server replace those of the app, older ones don't`() {
        val context = RuntimeEnvironment.getApplication()
        val folder = File(context.filesDir, "high-speed-rail").apply { mkdirs() }
        val ground = MapGround(LightPalette, MapLayers(transport = true))

        fun source() =
            json
                .parseToJsonElement(ground.style(context))
                .jsonObject
                .getValue("sources")
                .jsonObject
                .getValue("high-speed-rail")
                .jsonObject
                .getValue("data")
                .jsonPrimitive.content
        File(folder, "2020-01-01T00:00:00.000Z.json").writeText("{}")
        File(folder, "part").writeText("{")
        assertEquals("asset://high-speed-rail.json", source())
        val newer = File(folder, "2999-01-01T00:00:00.000Z.json").apply { writeText("{}") }
        assertEquals("file://${newer.path}", source())
    }

    @Test
    fun `every choice of layers has a style, on the ground its colours are for`() {
        val line = TransitLine("L", "#c8102e", paths)
        for (p in listOf(LightPalette, DarkPalette)) {
            for (choice in MapStyle.entries) {
                for ((transport, lines) in listOf(false to listOf(line), true to emptyList(), true to listOf(line))) {
                    val layers = MapLayers(choice, transport)
                    val ground = MapGround(p.on(layers), layers, lines)
                    val style = json.parseToJsonElement(ground.style(RuntimeEnvironment.getApplication())).jsonObject
                    val drawn = style.getValue("layers").jsonArray.map { it.jsonObject }
                    val land = drawn[0].getValue("paint").jsonObject.getValue("background-color")
                    assertEquals(ground.palette.land.hex, land.jsonPrimitive.content.lowercase())
                    assertEquals(transport, drawn.any { it["id"]?.jsonPrimitive?.content == "station" })
                    val fast = style.getValue("sources").jsonObject["high-speed-rail"]?.jsonObject
                    assertEquals(transport, fast != null)
                    // Packed from the server's folder.
                    fast?.getValue("data")?.jsonPrimitive?.content?.let {
                        val file = it.removePrefix("asset://")
                        RuntimeEnvironment
                            .getApplication()
                            .assets
                            .open(file)
                            .close()
                    }
                    val source = style.getValue("sources").jsonObject["transit-lines"]?.jsonObject
                    assertEquals(transport && lines.isNotEmpty(), source != null)
                    // The lines themselves, not the place kept for them.
                    if (source !=
                        null
                    ) {
                        assertEquals(
                            1,
                            source
                                .getValue("data")
                                .jsonObject
                                .getValue("features")
                                .jsonArray.size,
                        )
                    }
                }
            }
        }
    }
}
