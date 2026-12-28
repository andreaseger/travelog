package io.a6.travelog.ui

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.dp
import io.a6.travelog.R
import io.a6.travelog.data.Destination
import io.a6.travelog.data.GuideTitle
import io.a6.travelog.data.Idea
import io.a6.travelog.data.IdeaFields
import io.a6.travelog.data.IdeaSource
import io.a6.travelog.data.KeptWith
import io.a6.travelog.data.Loaded
import io.a6.travelog.data.Paths
import io.a6.travelog.data.PlaceDetails
import io.a6.travelog.data.Plan
import io.a6.travelog.data.ServerConfig
import io.a6.travelog.data.Suggestion
import io.a6.travelog.data.Suggestions
import io.a6.travelog.data.Travelog
import io.a6.travelog.rules.IdeaFinder
import io.a6.travelog.rules.SuggestionGroup
import io.a6.travelog.rules.distanceText
import io.a6.travelog.rules.groupSuggestions
import io.a6.travelog.rules.plural
import io.a6.travelog.rules.searchSuggestions
import io.a6.travelog.rules.shownLocalName
import io.a6.travelog.rules.suggestionKinds
import io.a6.travelog.rules.with
import kotlinx.serialization.builtins.ListSerializer

/** What the guide lists in a Destination, one kind at a time; each becomes an Idea in one tap. */
@Composable
fun SuggestionsScreen(
    scope: TripScope,
    page: Page.Suggestions,
) {
    val app = scope.app
    val destination = scope.trip.destinations.find { it.id == page.destinationId }
    if (destination == null) {
        TopBar(app, "Suggested Ideas", scope.pages::back)
        Empty("This Destination isn't in the Trip", "It may have been deleted.")
        return
    }
    val path = Plan.suggestions(scope.tripId, destination.id, page.title)
    // Kept while the app runs: back from an Idea, the list is where it was.
    var answer by remember(path) { mutableStateOf(Loaded(app.suggested(path), pending = true)) }
    var tries by remember { mutableStateOf(0) }
    LaunchedEffect(path, tries) {
        if (answer.value == null) {
            answer = Loaded(pending = true)
            answer = app.suggest(path) { answer = Loaded(problem = "Still reading", pending = true) }
        }
    }
    var map by rememberSaveable { mutableStateOf(false) }
    val found = answer.value
    Column(Modifier.fillMaxSize()) {
        TopBar(app, "Suggested Ideas for ${destination.name}", scope.pages::back) {
            if (!found?.suggestions.isNullOrEmpty()) {
                IconAction(if (map) R.drawable.ic_list else R.drawable.ic_map, if (map) "List" else "Map") {
                    map = !map
                }
            }
        }
        when {
            found == null && answer.pending -> {
                if (answer.problem != null) {
                    Quiet(
                        "Still reading Wikivoyage. A big city can take a minute the first time.",
                        Modifier.padding(Side),
                    )
                }
                Loading()
            }

            found == null -> {
                Empty("The suggestions didn't load", answer.problem.orEmpty()) {
                    Action("Try again") { tries++ }
                }
            }

            found.page == null -> {
                OtherPages(page.title ?: destination.name, found.others) {
                    scope.pages.open(Page.Suggestions(destination.id, it))
                }
            }

            found.suggestions.isEmpty() -> {
                Empty(
                    "Nothing to suggest",
                    "The page ${found.page.title} on Wikivoyage lists no places to see, eat or sleep.",
                )
            }

            else -> {
                Found(scope, destination, found, map)
            }
        }
    }
}

/** No page is clearly about this Destination: which other one to take. */
@Composable
private fun OtherPages(
    name: String,
    others: List<GuideTitle>,
    onPick: (String) -> Unit,
) {
    Empty(
        "Wikivoyage has no page for $name",
        if (others.isEmpty()) {
            "Find a place from the Stop, or add your own Ideas there."
        } else {
            "One of these may have what you are looking for."
        },
    )
    LazyColumn(Modifier.fillMaxSize().navigationBarsPadding()) {
        items(others) { other ->
            ListRow(
                other.title,
                meta = other.km?.let { "${distanceText(it * 1000)} away" },
                onClick = { onPick(other.title) },
            )
        }
    }
}

@Composable
private fun Found(
    scope: TripScope,
    destination: Destination,
    found: Suggestions,
    map: Boolean,
) {
    val app = scope.app
    val listed by app.answer(Paths.ideas(scope.tripId), ListSerializer(Idea.serializer()), List<Idea>::with)
    val ideas = listed.value
    if (ideas == null) {
        // Without them everything would look new.
        if (listed.pending) {
            Loading()
        } else {
            Empty("The Trip's Ideas didn't load", listed.problem.orEmpty()) {
                Action("Try again") { app.fetch(Paths.ideas(scope.tripId)) }
            }
        }
        return
    }
    // Worked out here from the Ideas as they are now: one may have been added another way since.
    val finder = remember(ideas, destination) { IdeaFinder(ideas, destination) }
    val planner = rememberIdeaPlanner(scope, scope.now.date)
    val all = found.suggestions
    val counts = remember(all) { all.groupingBy { it.kind }.eachCount() }
    val kinds = suggestionKinds.filterKeys { it in counts }
    var picked by rememberSaveable { mutableStateOf(kinds.keys.firstOrNull()) }
    var text by rememberSaveable { mutableStateOf("") }
    val typed = text.trim()
    val shown =
        remember(all, picked, typed) {
            if (typed.isEmpty()) all.filter { it.kind == picked } else searchSuggestions(all, typed)
        }
    var openedRef by rememberSaveable { mutableStateOf<String?>(null) }
    var openedIdea by rememberSaveable { mutableStateOf<String?>(null) }
    // Being saved, each with the id its Idea gets: trying again after a lost answer makes no second one.
    val ids = remember { mutableMapOf<String, String>() }
    val adding = remember { mutableStateMapOf<String, Boolean>() }

    fun localOf(it: Suggestion) = shownLocalName(it.localName, false, found.lang, scope.trip.trip.localNames)

    fun add(suggestion: Suggestion) {
        if (suggestion.ref in adding || finder.find(suggestion) != null) return
        adding[suggestion.ref] = true
        val id = ids.getOrPut(suggestion.ref, ::newKey)
        // Only one without a spot of its own needs to be told where it belongs.
        val fields = IdeaFields(keptWith = KeptWith(destination.id).takeIf { suggestion.lat == null })
        app.finish {
            val request = Plan.createIdea(scope.tripId, id, IdeaSource(ref = suggestion.ref), fields = fields)
            val made = app.keepIdea(scope.tripId, id, request, IdeaFields())
            val problem = made.problem
            adding.remove(suggestion.ref)
            if (problem == null) {
                app.say("${suggestion.name} added to the Ideas") {
                    ids.remove(suggestion.ref)
                    app.finish {
                        val undo = Plan.takeBackIdea(scope.tripId, made.idea?.id ?: id)
                        val failed = app.change(undo, touches = listOf(Paths.ideas(scope.tripId))).problem
                        if (failed != null) app.say("${suggestion.name} wasn't removed. $failed")
                    }
                }
                // For the way there without a connection.
                app.fetch(Paths.place(suggestion.ref))
            } else {
                app.say("${suggestion.name} wasn't added. $problem")
            }
        }
    }

    @Composable
    fun SuggestionRow(suggestion: Suggestion) =
        ListRow(
            placeName(suggestion.name, localOf(suggestion)),
            meta =
                listOfNotNull(
                    suggestionKinds[suggestion.kind].takeIf { typed.isNotEmpty() },
                    suggestion.district.takeIf { typed.isNotEmpty() },
                    "Not on the map".takeIf { suggestion.lat == null },
                    suggestion.run { description ?: hours ?: address },
                ).joinToString(" · "),
            metaLines = 2,
            leading = {
                Symbol(categoryIcons[suggestion.category] ?: R.drawable.ic_attractions, tint = palette.muted)
            },
            trailing = {
                when {
                    finder.find(suggestion) != null -> {
                        Box(Modifier.size(48.dp), Alignment.Center) {
                            Symbol(R.drawable.ic_check, label = "It is an Idea", tint = palette.muted)
                        }
                    }

                    suggestion.ref in adding -> {
                        Box(Modifier.size(48.dp), Alignment.Center) {
                            Symbol(R.drawable.ic_cloud_upload, label = "Saving", tint = palette.muted)
                        }
                    }

                    else -> {
                        IconAction(R.drawable.ic_add, "Add ${suggestion.name} to the Ideas") { add(suggestion) }
                    }
                }
            },
            onClick = { openedRef = suggestion.ref },
        )

    if (!map) {
        TextField(
            text,
            { text = it },
            Modifier.fillMaxWidth().padding(horizontal = Side, vertical = 8.dp),
            label = { Text("Search the suggestions") },
            leadingIcon = { Symbol(R.drawable.ic_search, tint = palette.muted) },
            trailingIcon =
                if (text.isEmpty()) {
                    null
                } else {
                    ({ IconAction(R.drawable.ic_close, "Clear") { text = "" } })
                },
            singleLine = true,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
        )
    }
    if (typed.isEmpty()) {
        Row(
            Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = Side, vertical = 8.dp),
            Arrangement.spacedBy(8.dp),
        ) {
            for ((kind, label) in kinds) Option("$label ${counts[kind]}", kind == picked) { picked = kind }
        }
    }
    if (map) {
        val onMap = shown.filter { it.at != null }
        val layers = rememberMapLayers(scope, destination.id)
        Box(Modifier.fillMaxSize()) {
            TripMap(
                ground = layers.ground,
                markers =
                    onMap.map {
                        val pin = finder.find(it)?.pin ?: Pin.SUGGESTION
                        Marker(it.ref, it.at!!, pin, it.name)
                    },
                path = emptyList(),
                selected = openedRef,
                fit = onMap.map { it.at!! }.ifEmpty { listOfNotNull(destination.at) },
                fitKey = listOf(picked, typed),
                onSelect = { openedRef = it },
                modifier = Modifier.fillMaxSize(),
            )
            LayersButton(app, layers.hint, Modifier.align(Alignment.TopEnd).padding(12.dp))
        }
    } else {
        // A big city's districts are folded but for the nearest one.
        var turned by rememberSaveable { mutableStateOf(emptyList<String>()) }
        val groups = remember(shown) { groupSuggestions(shown, found.page?.title.orEmpty()) }
        // From the top again for another kind, and where it was when coming back.
        key(picked, typed) {
            LazyColumn(Modifier.fillMaxSize().navigationBarsPadding()) {
                found.page?.let { source ->
                    item("credit") {
                        val before = "${plural(all.size, "place")} from the page ${source.title} on "
                        GuideCredit(source.url, before, Modifier.padding(horizontal = Side, vertical = 8.dp))
                    }
                }
                if (typed.isNotEmpty()) {
                    if (shown.isEmpty()) {
                        item("none") { Quiet("No suggestion has “$typed” in it.", Modifier.padding(Side)) }
                    }
                    items(shown, key = { it.ref }) { SuggestionRow(it) }
                } else {
                    groups.forEachIndexed { i, group ->
                        val key = "$picked ${group.title}"
                        val open = !group.isDistrict || (i == 0) != (key in turned)
                        heading(group, open) { turned = if (key in turned) turned - key else turned + key }
                        if (open) items(group.list, key = { it.ref }) { SuggestionRow(it) }
                    }
                }
            }
        }
    }
    val opened = all.find { it.ref == openedRef }
    val idea = opened?.let(finder::find)
    if (opened != null) {
        SuggestionSheet(
            opened,
            localOf(opened),
            destination.name,
            saving = opened.ref in adding,
            isIdea = idea != null,
            onAdd = { add(opened) },
            onIdea = {
                openedRef = null
                openedIdea = idea?.id
            },
        ) { openedRef = null }
    }
    ideas.find { it.id == openedIdea }?.let {
        IdeaSheet(scope, it, { planner.choose(it) }) { openedIdea = null }
    }
    planner.Overlays()
}

/** The name of a district, which folds, or of a part of the page, which doesn't. */
private fun LazyListScope.heading(
    group: SuggestionGroup,
    open: Boolean,
    onTurn: () -> Unit,
) {
    val title = group.title ?: return
    item("group:$title") {
        if (group.isDistrict) {
            ListRow(
                title,
                Modifier.semantics {
                    heading()
                    stateDescription = if (open) "Open" else "Folded"
                },
                meta =
                    group.list
                        .take(3)
                        .joinToString { it.name }
                        .takeIf { !open },
                metaLines = 1,
                trailing = {
                    Quiet("${group.list.size}")
                    Symbol(
                        R.drawable.ic_chevron_right,
                        Modifier.padding(12.dp).rotate(if (open) 90f else 0f),
                        tint = palette.muted,
                    )
                },
                onClick = onTurn,
            )
        } else {
            Heading("$title  ${group.list.size}", Modifier.padding(Side, 20.dp, Side, 4.dp), Type.title)
        }
    }
}

/** All that the guide says about one place. */
@Composable
private fun SuggestionSheet(
    suggestion: Suggestion,
    local: String?,
    city: String,
    saving: Boolean,
    isIdea: Boolean,
    onAdd: () -> Unit,
    onIdea: () -> Unit,
    onClose: () -> Unit,
) = Sheet(onClose) {
    val context = LocalContext.current
    Column(Modifier.padding(horizontal = Side), Arrangement.spacedBy(8.dp)) {
        Column {
            Heading(suggestion.name)
            local?.let { Text(it, style = Type.body, color = palette.muted) }
            Quiet(
                listOfNotNull(
                    suggestionKinds[suggestion.kind],
                    categoryNames[suggestion.category],
                    suggestion.district,
                    suggestion.km?.let { "${distanceText(it * 1000)} from the middle of $city" },
                ).joinToString(" · "),
            )
            if (suggestion.lat == null) Quiet("Wikivoyage doesn't say where it is, so it won't be on the map.")
        }
        suggestion.run { GuideText(description, address, hours, price, directions, phone, website, url) }
        if (isIdea) {
            Action("Open the Idea", Modifier.fillMaxWidth(), icon = R.drawable.ic_check, onClick = onIdea)
        } else {
            Action(
                if (saving) "Saving…" else "Add to the Ideas",
                Modifier.fillMaxWidth(),
                Weight.PRIMARY,
                R.drawable.ic_add,
                enabled = !saving,
                onClick = onAdd,
            )
        }
        suggestion.at?.let { at ->
            Action("Google Maps", weight = Weight.TEXT, icon = R.drawable.ic_open_in_new) {
                context.open(placeLink(suggestion.name, at))
            }
        }
    }
}

/** The guide's words about a place, and where they are from. */
@Composable
private fun GuideText(
    description: String?,
    address: String?,
    hours: String?,
    price: String?,
    directions: String?,
    phone: String?,
    website: String?,
    url: String,
) = Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    // As text, not as the Markdown of notes: it isn't the traveller's own.
    description?.let { Text(it, style = Type.body, color = palette.ink) }

    @Composable
    fun Fact(
        label: String,
        value: String?,
    ) {
        if (value.isNullOrBlank()) return
        Column {
            Quiet(label)
            Text(value, style = Type.body, color = palette.ink)
        }
    }
    Fact("Address", address)
    Fact("Opening hours", hours)
    Fact("Price", price)
    Fact("Getting there", directions)
    Fact("Phone", phone)
    website?.let { address ->
        val shown = address.substringAfter("://").removePrefix("www.").removeSuffix("/")
        Text(linked(shown to address), style = Type.body, color = palette.ink)
    }
    GuideCredit(url, "From ")
}

private const val LICENSE = "https://creativecommons.org/licenses/by-sa/4.0/"

/** The credit CC BY-SA asks for, wherever Wikivoyage's words are. */
@Composable
private fun GuideCredit(
    url: String,
    before: String,
    modifier: Modifier = Modifier,
) = Text(
    buildAnnotatedString {
        append(before)
        append(linked("Wikivoyage" to url))
        append(", ")
        append(linked("CC BY-SA 4.0" to LICENSE))
    },
    modifier,
    palette.muted,
    style = Type.small,
)

private fun linked(link: Pair<String, String>) =
    buildAnnotatedString {
        val style = TextLinkStyles(SpanStyle(textDecoration = TextDecoration.Underline))
        withLink(LinkAnnotation.Url(link.second, style)) { append(link.first) }
    }

/** What the guide says about an Idea that was made from it; nothing for any other. */
@Composable
fun GuideOf(
    app: Travelog,
    placeRef: String,
    /** Whether to say its opening hours too, when they aren't shown already. */
    hours: Boolean,
) {
    val answer by app.answer(Paths.place(placeRef), PlaceDetails.serializer())
    val place = answer.value
    val guide = place?.guide
    if (guide != null) {
        Column(Modifier.padding(vertical = 8.dp)) {
            val lines = place.openingHours?.weekdayDescriptions?.takeIf { hours }
            GuideText(
                guide.description,
                place.address,
                lines?.joinToString("\n"),
                guide.price,
                guide.directions,
                place.phone,
                place.website,
                guide.url,
            )
        }
    } else if (answer.problem != null) {
        Quiet("What Wikivoyage says about it isn't on the phone: ${answer.problem}")
    }
}

/** The way to a Destination's suggestions; nothing where the server can't ask for them. */
@Composable
fun SuggestIdeas(
    scope: TripScope,
    destinationId: String,
    modifier: Modifier = Modifier,
) {
    val config by scope.app.answer(
        Paths.CONFIG,
        io.a6.travelog.data.ServerConfig
            .serializer(),
    )
    if (config.value?.suggestionsEnabled != true) return
    Action("Suggest Ideas", modifier, icon = R.drawable.ic_lightbulb) {
        scope.pages.open(Page.Suggestions(destinationId))
    }
}
