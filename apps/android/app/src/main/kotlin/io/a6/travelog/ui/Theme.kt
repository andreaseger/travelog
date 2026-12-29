package io.a6.travelog.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import io.a6.travelog.data.MapLayers
import io.a6.travelog.data.MapStyle

/** The colours of Quiet, docs/design/design-language.md; the values are those of the web's tokens.ts. */
@Immutable
data class Palette(
    val dark: Boolean,
    val ground: Color,
    val panel: Color,
    val ink: Color,
    val muted: Color,
    val line: Color,
    val rule: Color,
    val past: Color,
    val free: Color,
    val now: Color,
    val onNow: Color,
    val problem: Color,
    val problemTint: Color,
    /** Of the map, below everything. */
    val land: Color,
) {
    /** On a map with colours: what is behind you gets a stronger grey, to be seen on green and blue. */
    fun on(layers: MapLayers) =
        when (layers.style) {
            MapStyle.QUIET -> this
            MapStyle.NATURAL -> on(light = 0xFF6F6F6F to 0xFFF3F1EA, dark = 0xFF858585 to 0xFF1D1E1B)
            MapStyle.OUTDOORS -> on(light = 0xFF666666 to 0xFFF4F1E4, dark = 0xFF8C8C8C to 0xFF1F211B)
            MapStyle.CITY -> on(light = 0xFF707070 to 0xFFF1F0EE, dark = 0xFF868686 to 0xFF1B1B1C)
        }

    /** The grey of the past and the land, of `mapGrounds` in tokens.ts. */
    private fun on(
        light: Pair<Long, Long>,
        dark: Pair<Long, Long>,
    ) = (if (this.dark) dark else light).let { (past, land) -> copy(past = Color(past), land = Color(land)) }
}

val LightPalette =
    Palette(
        dark = false,
        ground = Color(0xFFFFFFFF),
        panel = Color(0xFFF4F4F4),
        ink = Color(0xFF111111),
        muted = Color(0xFF5A5A5A),
        line = Color(0xFFE2E2E2),
        rule = Color(0xFF858585),
        past = Color(0xFF8F8F8F),
        free = Color(0xFFDCDCDC),
        now = Color(0xFF2B50FF),
        onNow = Color(0xFFFFFFFF),
        problem = Color(0xFFC4231A),
        problemTint = Color(0xFFFCEBE9),
        land = Color(0xFFEDEDED),
    )

val DarkPalette =
    Palette(
        dark = true,
        ground = Color(0xFF101010),
        panel = Color(0xFF212121),
        ink = Color(0xFFEDEDED),
        muted = Color(0xFFA8A8A8),
        line = Color(0xFF2C2C2C),
        rule = Color(0xFF7A7A7A),
        past = Color(0xFF6E6E6E),
        free = Color(0xFF3A3A3A),
        now = Color(0xFF8FA2FF),
        onNow = Color(0xFF101010),
        problem = Color(0xFFFF7D73),
        problemTint = Color(0xFF2E1614),
        land = Color(0xFF1F1F1F),
    )

private val LocalPalette = staticCompositionLocalOf { LightPalette }

val palette: Palette
    @Composable @ReadOnlyComposable
    get() = LocalPalette.current

/** The phone's sizes of the design language, in the system's own font. */
object Type {
    private const val FIGURES = "tnum"
    val time =
        TextStyle(
            fontSize = 64.sp,
            lineHeight = 68.sp,
            fontWeight = FontWeight.SemiBold,
            letterSpacing = (-0.02).em,
            fontFeatureSettings = FIGURES,
        )
    val h1 =
        TextStyle(fontSize = 28.sp, lineHeight = 34.sp, fontWeight = FontWeight.SemiBold, letterSpacing = (-0.02).em)
    val h2 =
        TextStyle(fontSize = 20.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold, letterSpacing = (-0.01).em)
    val title = TextStyle(fontSize = 16.sp, lineHeight = 24.sp, fontWeight = FontWeight.SemiBold)
    val body = TextStyle(fontSize = 16.sp, lineHeight = 24.sp)
    val small = TextStyle(fontSize = 14.sp, lineHeight = 20.sp)
    val clock = TextStyle(fontSize = 16.sp, lineHeight = 24.sp, fontFeatureSettings = FIGURES)
}

@Composable
fun QuietTheme(content: @Composable () -> Unit) {
    val dark = isSystemInDarkTheme()
    val p = if (dark) DarkPalette else LightPalette
    val colors =
        (if (dark) darkColorScheme() else lightColorScheme()).copy(
            primary = p.ink,
            onPrimary = p.ground,
            primaryContainer = p.ink,
            onPrimaryContainer = p.ground,
            secondary = p.ink,
            onSecondary = p.ground,
            secondaryContainer = p.panel,
            onSecondaryContainer = p.ink,
            background = p.ground,
            onBackground = p.ink,
            surface = p.ground,
            onSurface = p.ink,
            surfaceVariant = p.panel,
            onSurfaceVariant = p.muted,
            surfaceTint = p.ground,
            surfaceContainerLowest = p.ground,
            surfaceContainerLow = p.ground,
            surfaceContainer = p.ground,
            surfaceContainerHigh = p.panel,
            surfaceContainerHighest = p.panel,
            inverseSurface = p.ink,
            inverseOnSurface = p.ground,
            inversePrimary = p.ground,
            outline = p.rule,
            outlineVariant = p.line,
            error = p.problem,
            onError = p.ground,
        )
    val corner = RoundedCornerShape(4.dp)
    CompositionLocalProvider(LocalPalette provides p) {
        MaterialTheme(
            colorScheme = colors,
            shapes = Shapes(corner, corner, corner, corner, corner),
            typography =
                MaterialTheme.typography.copy(bodyLarge = Type.body, bodyMedium = Type.small, labelLarge = Type.title),
            content = content,
        )
    }
}
