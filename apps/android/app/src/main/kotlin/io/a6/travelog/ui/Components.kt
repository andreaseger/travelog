package io.a6.travelog.ui

import androidx.annotation.DrawableRes
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.a6.travelog.R
import kotlinx.coroutines.delay

private val Corner = RoundedCornerShape(4.dp)

/** The side of every screen. */
val Side = 20.dp

@Composable
fun Symbol(
    @DrawableRes id: Int,
    modifier: Modifier = Modifier,
    label: String? = null,
    size: Dp = 24.dp,
    tint: Color = palette.ink,
) = Icon(painterResource(id), label, modifier.size(size), tint)

@Composable
fun IconAction(
    @DrawableRes id: Int,
    label: String,
    modifier: Modifier = Modifier,
    tint: Color = palette.ink,
    onClick: () -> Unit,
) = Box(
    modifier.size(48.dp).clip(Corner).clickable(role = Role.Button, onClickLabel = label, onClick = onClick),
    Alignment.Center,
) { Symbol(id, label = label, tint = tint) }

/** One of the buttons on a map. */
@Composable
fun MapButton(
    @DrawableRes id: Int,
    label: String,
    modifier: Modifier = Modifier,
    tint: Color = palette.ink,
    onClick: () -> Unit,
) = IconAction(id, label, modifier.background(palette.ground).border(1.dp, palette.line), tint, onClick)

/** DANGER is only for the step that confirms deleting. */
enum class Weight { PRIMARY, SECONDARY, TEXT, DANGER }

/** Primary is ink, at most one on a screen. */
@Composable
fun Action(
    text: String,
    modifier: Modifier = Modifier,
    weight: Weight = Weight.SECONDARY,
    @DrawableRes icon: Int? = null,
    enabled: Boolean = true,
    /** Said instead of [text] where that alone is not clear. */
    label: String? = null,
    onClick: () -> Unit,
) {
    val p = palette
    val ground =
        when (weight) {
            Weight.PRIMARY -> p.ink
            Weight.SECONDARY -> p.panel
            Weight.TEXT, Weight.DANGER -> Color.Transparent
        }
    val ink =
        when {
            !enabled -> p.past
            weight == Weight.PRIMARY -> p.ground
            weight == Weight.DANGER -> p.problem
            else -> p.ink
        }
    Row(
        modifier
            .heightIn(min = 48.dp)
            .clip(Corner)
            .background(if (enabled) ground else p.panel)
            .clickable(enabled, role = Role.Button, onClick = onClick)
            .then(if (label != null) Modifier.clearAndSetSemantics { contentDescription = label } else Modifier)
            .padding(horizontal = if (ground == Color.Transparent) 8.dp else 16.dp, vertical = 10.dp),
        Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
        Alignment.CenterVertically,
    ) {
        icon?.let { Symbol(it, size = 20.dp, tint = ink) }
        Text(text, style = Type.title, color = ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
fun Line(modifier: Modifier = Modifier) = HorizontalDivider(modifier, 1.dp, palette.line)

@Composable
fun Heading(
    text: String,
    modifier: Modifier = Modifier,
    style: TextStyle = Type.h2,
) = Text(text, modifier.semantics { heading() }, palette.ink, style = style)

@Composable
fun Quiet(
    text: String,
    modifier: Modifier = Modifier,
    color: Color = palette.muted,
    maxLines: Int = Int.MAX_VALUE,
) = Text(text, modifier, color, overflow = TextOverflow.Ellipsis, maxLines = maxLines, style = Type.small)

/** A line of a list: something small at the left, a title and one more line, something at the right. */
@Composable
fun ListRow(
    title: AnnotatedString,
    modifier: Modifier = Modifier,
    meta: String? = null,
    metaLines: Int = Int.MAX_VALUE,
    problem: String? = null,
    faded: Boolean = false,
    line: Boolean = true,
    onClick: (() -> Unit)? = null,
    leading: (@Composable () -> Unit)? = null,
    trailing: (@Composable RowScope.() -> Unit)? = null,
) {
    Column {
        Row(
            modifier
                .fillMaxWidth()
                .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
                .heightIn(min = 56.dp)
                .padding(start = Side, end = if (trailing == null) Side else 8.dp, top = 8.dp, bottom = 8.dp),
            Arrangement.spacedBy(12.dp),
            Alignment.CenterVertically,
        ) {
            leading?.invoke()
            Column(Modifier.weight(1f)) {
                Text(title, style = Type.title, color = if (faded) palette.muted else palette.ink)
                if (!meta.isNullOrEmpty()) Quiet(meta, maxLines = metaLines)
                if (problem != null) Problem(problem)
            }
            trailing?.invoke(this)
        }
        if (line) Line(Modifier.padding(horizontal = Side))
    }
}

@Composable
fun ListRow(
    title: String,
    modifier: Modifier = Modifier,
    meta: String? = null,
    metaLines: Int = Int.MAX_VALUE,
    problem: String? = null,
    faded: Boolean = false,
    onClick: (() -> Unit)? = null,
    leading: (@Composable () -> Unit)? = null,
    trailing: (@Composable RowScope.() -> Unit)? = null,
) = ListRow(
    AnnotatedString(title),
    modifier,
    meta,
    metaLines,
    problem,
    faded,
    onClick = onClick,
    leading = leading,
    trailing = trailing,
)

/** Red always comes with its triangle and says why. */
@Composable
fun Problem(text: String) =
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
        Symbol(R.drawable.ic_warning, size = 16.dp, tint = palette.problem)
        Quiet(text, color = palette.problem)
    }

@Composable
fun Banner(
    text: String,
    action: String? = null,
    problem: Boolean = false,
    onAction: () -> Unit = {},
) {
    Row(
        Modifier
            .fillMaxWidth()
            .background(if (problem) palette.problemTint else palette.panel)
            .padding(start = Side, end = 8.dp, top = 4.dp, bottom = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text,
            Modifier.weight(1f).padding(vertical = 8.dp),
            style = Type.small,
            color = if (problem) palette.problem else palette.ink,
        )
        if (action != null) Action(action, weight = Weight.TEXT, onClick = onAction)
    }
}

/** What a place is for and the next step. */
@Composable
fun Empty(
    title: String,
    text: String,
    action: (@Composable () -> Unit)? = null,
) = Column(Modifier.fillMaxWidth().padding(Side), Arrangement.spacedBy(8.dp)) {
    Text(title, style = Type.title, color = palette.ink)
    Quiet(text)
    action?.invoke()
}

/** Nothing for a moment, so a quick answer doesn't flicker. */
@Composable
fun Loading() {
    var show by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        delay(300)
        show = true
    }
    if (!show) return
    Column(Modifier.padding(Side).semantics { contentDescription = "Loading" }, Arrangement.spacedBy(12.dp)) {
        repeat(4) { Box(Modifier.fillMaxWidth(if (it == 0) 0.5f else 1f).height(24.dp).background(palette.panel)) }
    }
}

/** Empty is not done, ink with a tick is done. */
@Composable
fun DoneBox(
    name: String,
    done: Boolean,
    faded: Boolean = false,
    onToggle: (Boolean) -> Unit,
) {
    val p = palette
    Box(
        Modifier
            .size(48.dp)
            .clip(Corner)
            .toggleable(done, role = Role.Checkbox, onValueChange = onToggle)
            .semantics { contentDescription = "$name done" },
        Alignment.Center,
    ) {
        val fill = if (faded) p.past else p.ink
        Box(
            Modifier
                .size(22.dp)
                .clip(Corner)
                .then(if (done) Modifier.background(fill) else Modifier.border(1.5.dp, p.rule, Corner)),
            Alignment.Center,
        ) { if (done) Symbol(R.drawable.ic_check, size = 18.dp, tint = p.ground) }
    }
}

/** How far a booking has got, as a shape; the word is for screen readers. */
@Composable
fun StatusMark(
    status: String?,
    modifier: Modifier = Modifier,
    faded: Boolean = false,
) {
    val ink = if (faded) palette.past else palette.ink
    val word = statusWords[status] ?: return
    Canvas(modifier.size(10.dp).semantics { contentDescription = word }) {
        val stroke = 1.5.dp.toPx()
        val radius = (size.minDimension - stroke) / 2
        when (status) {
            "booked" -> {
                drawCircle(ink)
            }

            "planned" -> {
                drawCircle(ink, radius, style = Stroke(stroke))
            }

            "idea" -> {
                drawCircle(
                    ink,
                    radius,
                    style = Stroke(stroke, pathEffect = PathEffect.dashPathEffect(floatArrayOf(stroke, stroke * 1.4f))),
                )
            }

            "cancelled" -> {
                drawCircle(ink, radius, style = Stroke(stroke))
                drawLine(ink, Offset(0f, size.height), Offset(size.width, 0f), stroke)
            }

            else -> {
                drawCircle(ink, radius, style = Stroke(stroke))
                drawLine(ink, center + Offset(-radius / 2, 0f), center + Offset(-radius / 8, radius / 2.5f), stroke)
                drawLine(
                    ink,
                    center + Offset(-radius / 8, radius / 2.5f),
                    center + Offset(radius / 2, -radius / 2.5f),
                    stroke,
                )
            }
        }
    }
}

val statusWords =
    mapOf(
        "booked" to "Booked",
        "planned" to "Planned",
        "idea" to "Idea",
        "cancelled" to "Cancelled",
        "noBooking" to "No booking needed",
    )

enum class Night { PAST, TONIGHT, BOOKED, PLANNED, FREE }

/** A Stop's nights, a block each, so a long Stop looks long. */
@Composable
fun NightBlocks(
    nights: List<Night>,
    modifier: Modifier = Modifier,
) {
    val p = palette
    Canvas(modifier.widthIn(max = (nights.size * 14).dp).fillMaxWidth().height(12.dp)) {
        val step = size.width / nights.size
        val width = step - 2.dp.toPx()
        nights.forEachIndexed { i, night ->
            val tall = night == Night.TONIGHT
            val height = if (tall) size.height else 8.dp.toPx()
            val at = Offset(i * step, (size.height - height) / 2)
            val radius = CornerRadius(1.dp.toPx())
            when (night) {
                Night.PLANNED -> {
                    val line = 1.dp.toPx()
                    drawRoundRect(
                        p.ink,
                        at + Offset(line / 2, line / 2),
                        Size(width - line, height - line),
                        radius,
                        Stroke(line),
                    )
                }

                else -> {
                    val fill =
                        when (night) {
                            Night.PAST -> p.past
                            Night.TONIGHT -> p.now
                            Night.FREE -> p.free
                            else -> p.ink
                        }
                    drawRoundRect(fill, at, Size(width, height), radius)
                }
            }
        }
    }
}

/** A name, and after it the local one, quieter. */
@Composable
fun placeName(
    name: String,
    local: String?,
): AnnotatedString {
    val muted = palette.muted
    return buildAnnotatedString {
        append(name)
        if (local != null) withStyle(SpanStyle(muted, fontWeight = FontWeight.Normal)) { append(" $local") }
    }
}

private val INLINE = Regex("""\*\*(.+?)\*\*|\[([^\]]+)]\((https?://[^)\s]+)\)|https?://[^\s<>)]+""")

/** The little Markdown notes have: headings, lists, bold and links. */
@Composable
fun Notes(
    text: String,
    modifier: Modifier = Modifier,
) {
    val link = TextLinkStyles(SpanStyle(textDecoration = TextDecoration.Underline))
    val rich =
        remember(text) {
            buildAnnotatedString {
                text.trim().lines().forEachIndexed { i, line ->
                    if (i > 0) append('\n')
                    val heading = line.startsWith("#")
                    val rest =
                        when {
                            heading -> line.trimStart('#').trim()
                            line.startsWith("- ") || line.startsWith("* ") -> "• " + line.drop(2)
                            else -> line
                        }
                    withStyle(SpanStyle(fontWeight = if (heading) FontWeight.SemiBold else null)) {
                        var at = 0
                        for (found in INLINE.findAll(rest)) {
                            append(rest.substring(at, found.range.first))
                            val (bold, name, url) = found.destructured
                            if (bold.isNotEmpty()) {
                                withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(bold) }
                            } else {
                                withLink(LinkAnnotation.Url(url.ifEmpty { found.value }, link)) {
                                    append(name.ifEmpty { found.value })
                                }
                            }
                            at = found.range.last + 1
                        }
                        append(rest.substring(at))
                    }
                }
            }
        }
    Text(rich, modifier, palette.ink, style = Type.body)
}

val categoryIcons =
    mapOf(
        "food" to R.drawable.ic_restaurant,
        "cafe" to R.drawable.ic_local_cafe,
        "bar" to R.drawable.ic_nightlife,
        "temple" to R.drawable.ic_temple_buddhist,
        "museum" to R.drawable.ic_museum,
        "park" to R.drawable.ic_park,
        "hike" to R.drawable.ic_hiking,
        "diving" to R.drawable.ic_scuba_diving,
        "beach" to R.drawable.ic_beach_access,
        "viewpoint" to R.drawable.ic_landscape,
        "shopping" to R.drawable.ic_shopping_bag,
        "activity" to R.drawable.ic_attractions,
        "photoSpot" to R.drawable.ic_photo_camera,
        "stay" to R.drawable.ic_bed,
    )

@DrawableRes
fun modeIcon(mode: String?) =
    when (mode) {
        "walk" -> R.drawable.ic_directions_walk
        "transit" -> R.drawable.ic_subway
        "taxi" -> R.drawable.ic_local_taxi
        "car" -> R.drawable.ic_directions_car
        "flight" -> R.drawable.ic_flight
        "bus" -> R.drawable.ic_directions_bus
        "ferry" -> R.drawable.ic_directions_boat
        else -> R.drawable.ic_train
    }
