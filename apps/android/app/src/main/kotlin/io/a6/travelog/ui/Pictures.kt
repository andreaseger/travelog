package io.a6.travelog.ui

import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.graphics.toColorInt
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.a6.travelog.R
import io.a6.travelog.data.Idea
import io.a6.travelog.data.Loaded
import io.a6.travelog.data.Paths
import io.a6.travelog.data.Picture
import io.a6.travelog.data.Plan
import io.a6.travelog.data.ServerConfig
import io.a6.travelog.data.ShownPicture
import io.a6.travelog.data.Travelog
import io.a6.travelog.data.WriteRequest
import io.a6.travelog.rules.daySearches
import io.a6.travelog.rules.dayText
import io.a6.travelog.rules.placeSearches
import io.a6.travelog.rules.unsplashLink
import io.a6.travelog.rules.urlAt
import kotlinx.coroutines.launch
import kotlinx.serialization.builtins.ListSerializer

// Pictures from Unsplash (ADR 0011), as on the web (features/pictures). The server looks for them, so its key
// is never on the phone.

val PictureCorner = RoundedCornerShape(4.dp)

/** Where the page is about more than looking at it. */
val LowCover = 120.dp

/** Behind words on a picture, the same in the dark. */
private val Shade = Color(0x99000000)

private const val WORDS_MAX = 200

private val Picture.ground: Color?
    get() = color?.let { runCatching { Color(it.toColorInt()) }.getOrNull() }

/** The picture in the size it has on the screen. Its colour stands in until it is there, or for good offline. */
@Composable
private fun PictureImage(
    app: Travelog,
    picture: Picture,
    modifier: Modifier,
    /** Null where the words beside it say what it is. */
    label: String? = null,
) {
    // Tries again with the connection.
    val online by app.online.collectAsStateWithLifecycle()
    BoxWithConstraints(modifier.background(picture.ground ?: palette.panel)) {
        val (width, height) = constraints.maxWidth to constraints.maxHeight
        val url = remember(picture.url, width, height) { picture.urlAt(width, height) }
        val bitmap by produceState<Bitmap?>(null, url, online) { value = url?.let { app.pictures.load(it) } }
        // What is in memory is there from the first moment.
        (bitmap ?: url?.let(app.pictures::loaded))?.let {
            Image(remember(it) { it.asImageBitmap() }, label, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        }
    }
}

/** A small picture in a list. The credit is one tap away, with the large one. */
@Composable
fun Thumb(
    app: Travelog,
    picture: Picture,
    modifier: Modifier = Modifier,
    width: Dp = 72.dp,
) = PictureImage(app, picture, modifier.size(width, 48.dp).clip(PictureCorner))

/** "Photo: Mina Example on Unsplash", with the links Unsplash asks for. */
private fun creditOf(picture: Picture): AnnotatedString =
    buildAnnotatedString {
        val link = TextLinkStyles(SpanStyle(textDecoration = TextDecoration.Underline))
        append("Photo: ")
        withLink(LinkAnnotation.Url(unsplashLink(picture.photographerUrl), link)) { append(picture.photographer) }
        append(" on ")
        withLink(LinkAnnotation.Url(unsplashLink(picture.page), link)) { append("Unsplash") }
    }

/** The picture of a Trip, a Destination, a day or an Idea, and the ways to change it. */
class PictureChange(
    private val app: Travelog,
    /** What it is for. */
    private val name: String,
    /** Its own, or a borrowed one. */
    val shown: Picture?,
    /** What it is borrowed from; null when it is its own. */
    private val from: String?,
    /** What to look for, each one tap away. */
    private val searches: List<String>,
    /** Whether the server can look for pictures. */
    val enabled: Boolean,
    private val isOpen: Boolean,
    private val setOpen: (Boolean) -> Unit,
    /** Saves the photo with this id, or none, and returns why it didn't work. */
    private val save: suspend (String?) -> String?,
) {
    private val label = if (shown == null) "Find a picture" else "Change the picture"

    /** With who took it and what it is borrowed from; nothing without a picture. */
    @Composable
    fun Cover(
        modifier: Modifier = Modifier,
        height: Dp = 168.dp,
    ) {
        val picture = shown ?: return
        Box(modifier.fillMaxWidth().height(height)) {
            PictureImage(app, picture, Modifier.fillMaxSize(), picture.alt)
            Text(
                remember(picture, from) {
                    creditOf(picture) + AnnotatedString(from?.let { " · from $it" }.orEmpty())
                },
                Modifier.align(Alignment.BottomStart).background(Shade).padding(horizontal = 8.dp, vertical = 4.dp),
                Color.White,
                fontSize = 12.sp,
                lineHeight = 16.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (enabled) {
                IconAction(
                    R.drawable.ic_image,
                    label,
                    Modifier
                        .align(Alignment.TopEnd)
                        .padding(8.dp)
                        .clip(PictureCorner)
                        .background(palette.ground),
                ) { setOpen(true) }
            }
        }
    }

    /** The way to look for one in a list of what can be done; nothing where the server can't. */
    @Composable
    fun FindRow(
        meta: String? = null,
        /** Closes the menu it is in. */
        before: () -> Unit = {},
    ) {
        if (!enabled) return
        ListRow(label, meta = meta, leading = { Symbol(R.drawable.ic_image) }, onClick = {
            before()
            setOpen(true)
        })
    }

    /** The sheet to pick one: once on the screen, outside of what closes when it opens. */
    @Composable
    fun Overlays() {
        if (isOpen) Sheet({ setOpen(false) }) { Picker() }
    }

    @Composable
    private fun Picker() {
        // What to look for may still be loading.
        val first = searches.firstOrNull().orEmpty()
        var typed by rememberSaveable { mutableStateOf<String?>(null) }
        var asked by rememberSaveable { mutableStateOf<String?>(null) }
        val words = asked ?: first
        var found by remember { mutableStateOf(Loaded<List<Picture>>()) }
        var saving by remember { mutableStateOf<Saving?>(null) }
        var unsaved by remember { mutableStateOf<String?>(null) }
        val online by app.online.collectAsStateWithLifecycle()
        val keyboard = LocalSoftwareKeyboardController.current
        val coroutines = rememberCoroutineScope()
        LaunchedEffect(words) {
            if (words.isEmpty()) return@LaunchedEffect
            found = found.copy(problem = null, pending = true)
            found = app.ask(Plan.pictures(words), ListSerializer(Picture.serializer()))
        }

        fun look(text: String) {
            typed = text
            asked = text.trim()
            keyboard?.hide()
        }

        fun pick(photoId: String?) {
            if (saving != null) return
            // Its own one again changes nothing.
            if (photoId != null && photoId == shown?.id && from == null) return setOpen(false)
            saving = Saving(photoId)
            coroutines.launch {
                unsaved = save(photoId)
                if (unsaved == null) setOpen(false)
                saving = null
            }
        }
        Column(Modifier.padding(horizontal = Side), Arrangement.spacedBy(12.dp)) {
            Heading("Picture for $name")
            TextField(
                typed ?: first,
                { if (it.length <= WORDS_MAX) typed = it },
                Modifier.fillMaxWidth(),
                label = { Text("Search Unsplash") },
                trailingIcon = { IconAction(R.drawable.ic_search, "Search") { look(typed ?: first) } },
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions { look(typed ?: first) },
            )
            if (searches.size > 1) {
                FlowRow(
                    Modifier.selectableGroup(),
                    Arrangement.spacedBy(8.dp),
                    Arrangement.spacedBy(8.dp),
                ) { for (each in searches) Option(each, each == words) { look(each) } }
            }
            shown?.let { Now(it, saving) { pick(null) } }
            unsaved?.let { Problem(it) }
            val photos = found.value
            when {
                !photos.isNullOrEmpty() -> Photos(photos, saving, ::pick)
                photos != null && !found.pending -> Quiet("No pictures for “$words”. Try the name of the city.")
                !online -> Quiet("Looking for pictures needs a connection.")
                found.problem != null -> Problem(found.problem.orEmpty())
                words.isNotEmpty() -> Loading()
            }
        }
    }

    /** What is there now, and the way to do without. */
    @Composable
    private fun Now(
        picture: Picture,
        saving: Saving?,
        onRemove: () -> Unit,
    ) = Row(Modifier.heightIn(min = 48.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
        if (from != null) {
            Quiet("Now from $from", Modifier.weight(1f))
        } else {
            Text(remember(picture) { creditOf(picture) }, Modifier.weight(1f), palette.muted, style = Type.small)
            Action("Remove picture", weight = Weight.TEXT, enabled = saving == null, onClick = onRemove)
        }
    }

    @Composable
    private fun Photos(
        photos: List<Picture>,
        saving: Saving?,
        onPick: (String) -> Unit,
    ) = Column(Modifier.selectableGroup(), Arrangement.spacedBy(12.dp)) {
        for (row in photos.chunked(2)) {
            Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
                for (photo in row) Photo(photo, saving, Modifier.weight(1f)) { onPick(photo.id) }
                if (row.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }

    @Composable
    private fun Photo(
        photo: Picture,
        saving: Saving?,
        modifier: Modifier,
        onPick: () -> Unit,
    ) = Column(modifier) {
        val isShown = photo.id == shown?.id
        val label = photo.alt ?: "Photo by ${photo.photographer}"
        PictureImage(
            app,
            photo,
            Modifier
                .fillMaxWidth()
                .aspectRatio(1.5f)
                .then(if (isShown) Modifier.border(2.dp, palette.ink, PictureCorner).padding(4.dp) else Modifier)
                .clip(PictureCorner)
                .alpha(if (saving?.photoId == photo.id) 0.5f else 1f)
                .semantics { contentDescription = label }
                .selectable(isShown, enabled = saving == null, role = Role.Button, onClick = onPick),
        )
        Text(
            remember(photo) {
                buildAnnotatedString {
                    withLink(LinkAnnotation.Url(unsplashLink(photo.photographerUrl), TextLinkStyles(SpanStyle()))) {
                        append(photo.photographer)
                    }
                }
            },
            Modifier.padding(vertical = 4.dp),
            palette.muted,
            fontSize = 12.sp,
            lineHeight = 16.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }

    /** That one is being saved; without an id it is the picture being taken away. */
    private class Saving(
        val photoId: String?,
    )
}

/** [touches] are the answers that show it. */
@Composable
fun rememberPictureChange(
    app: Travelog,
    name: String,
    shown: ShownPicture?,
    searches: List<String>,
    touches: List<String>,
    request: (String?) -> WriteRequest,
): PictureChange {
    val config by app.answer(Paths.CONFIG, ServerConfig.serializer())
    var open by rememberSaveable { mutableStateOf(false) }
    return PictureChange(
        app,
        name,
        shown?.picture,
        shown?.from,
        searches,
        config.value?.picturesEnabled == true,
        open,
        { open = it },
    ) { photoId -> app.setPicture(shown?.takeIf { it.from == null }?.id, photoId, touches, request) }
}

/** For what never borrows one. */
@Composable
@JvmName("rememberOwnPictureChange")
fun rememberPictureChange(
    app: Travelog,
    name: String,
    own: Picture?,
    searches: List<String>,
    touches: List<String>,
    request: (String?) -> WriteRequest,
) = rememberPictureChange(
    app,
    name,
    own?.run { ShownPicture(id, url, page, color, alt, photographer, photographerUrl, from = null) },
    searches,
    touches,
    request,
)

/** A day's own picture, or that of its first Visit with one. */
@Composable
fun rememberDayPicture(
    scope: TripScope,
    day: DayView,
): PictureChange {
    val of = scope.trip.days.find { it.date == day.date }
    return rememberPictureChange(
        scope.app,
        dayText(day.date),
        of?.picture,
        daySearches(
            day.visits.filter { it.entry?.status != "skipped" }.mapNotNull { it.entry?.idea?.name },
            day.here.lastOrNull()?.name,
            of?.title,
        ),
        listOf(Paths.trip(scope.tripId)),
    ) { Plan.setDayPicture(scope.tripId, day.date, it) }
}

@Composable
fun rememberIdeaPicture(
    scope: TripScope,
    idea: Idea,
) = rememberPictureChange(
    scope.app,
    idea.name,
    idea.picture,
    placeSearches(idea.name, idea.city?.name),
    // A day with it may borrow it.
    listOf(Paths.ideas(scope.tripId), Paths.trip(scope.tripId)),
) { Plan.setIdeaPicture(scope.tripId, idea.id, it) }
