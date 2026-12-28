package io.a6.travelog.ui

import androidx.activity.compose.BackHandler
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.SaveableStateHolder
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import io.a6.travelog.data.IdeaSource
import io.a6.travelog.data.Travelog
import io.a6.travelog.data.json
import io.a6.travelog.rules.Spot
import kotlinx.serialization.Serializable

/** A screen in front of a Trip's tabs, to find, write or change something. */
@Serializable
sealed interface Page {
    /** Finds an Idea or a new place, for a day, or for a Stop without saying which day. */
    @Serializable
    data class Search(
        val stopId: String? = null,
        val date: String? = null,
        /** The Visit of that day it goes right after. */
        val after: String? = null,
    ) : Page

    /** What the travel guide lists in a Destination. */
    @Serializable
    data class Suggestions(
        val destinationId: String,
        /** A page of the guide picked by hand. */
        val title: String? = null,
    ) : Page

    @Serializable
    data class NewIdea(
        val source: IdeaSource,
        /** The Idea's; the same as when it was added from the search. */
        val id: String,
        /** Of the place, to start from. */
        val name: String,
        /** Of the search it was found with. */
        val session: String,
        val destinationId: String?,
        val date: String?,
        /** The Visit of that day it goes right after. */
        val after: String? = null,
    ) : Page

    @Serializable
    data class EditIdea(
        val id: String,
    ) : Page

    @Serializable
    data class InboxIdea(
        val itemId: String,
    ) : Page

    /** A new note on a day, or one that is there. */
    @Serializable
    data class Note(
        val date: String,
        val entryId: String? = null,
    ) : Page

    @Serializable
    data class NewStop(
        val position: Int,
        /** To look for first. */
        val city: String = "",
    ) : Page

    @Serializable
    data object Todos : Page

    @Serializable
    data object Documents : Page

    @Serializable
    data object TripNotes : Page

    /** A new To-do, or one that is there. */
    @Serializable
    data class EditTodo(
        val id: String? = null,
    ) : Page
}

/** Pages about All Ideas, which are there without a Trip too. */
@Serializable
sealed interface SharedPage : Page

@Serializable
data object AllIdeasPage : SharedPage

/** Finds a place to save, first around what the map showed. */
@Serializable
data class FindSharedPage(
    override val lat: Double? = null,
    override val lng: Double? = null,
) : SharedPage,
    Spot

@Serializable
data class EditSharedPage(
    val id: String,
) : SharedPage

/** A [page] and the [id] its state is kept under while another one is in front of it. */
@Serializable
data class OpenPage(
    val id: String,
    val page: Page,
)

/** The pages on top of each other. Kept as text, so they are still there when Android has stopped the app. */
class Pages(
    private val saved: MutableState<String>,
) {
    private var all
        get() = json.decodeFromString<List<OpenPage>>(saved.value)
        set(value) {
            saved.value = json.encodeToString(value)
        }

    /** While something is being saved the page stays, or what comes after it would be lost. */
    var busy by mutableStateOf(false)

    /** Whether the page has something typed that going back would lose. */
    var unsaved by mutableStateOf(false)

    /** Whether to ask before that. */
    var asking by mutableStateOf(false)
        private set

    /** Back, by the user. */
    fun back() {
        if (busy) return
        if (unsaved) asking = true else close()
    }

    fun stay() {
        asking = false
    }

    val top get() = all.lastOrNull()

    fun open(page: Page) {
        all = all + OpenPage(newKey(), page)
    }

    fun has(id: String) = all.any { it.id == id }

    fun close() {
        asking = false
        all = all.dropLast(1)
    }

    /** Back to the tabs. */
    fun closeAll() {
        asking = false
        all = emptyList()
    }
}

@Composable
fun rememberPages(): Pages {
    val saved = rememberSaveable { mutableStateOf("[]") }
    return remember(saved) { Pages(saved) }
}

/** Tells the [pages] while this form has something [typed] that isn't saved. */
@Composable
fun Unsaved(
    pages: Pages,
    typed: Boolean,
) = DisposableEffect(typed) {
    pages.unsaved = typed
    onDispose { pages.unsaved = false }
}

/** Asks before a form with something typed is left. */
@Composable
fun AskToLeave(pages: Pages) {
    if (!pages.asking) return
    AlertDialog(
        onDismissRequest = pages::stay,
        confirmButton = { Action("Discard", weight = Weight.DANGER, onClick = pages::close) },
        dismissButton = { Action("Keep writing", weight = Weight.TEXT, onClick = pages::stay) },
        title = { Text("Discard what you typed?") },
        text = { Text("It isn't saved yet.") },
        containerColor = palette.ground,
    )
}

/** The page on top, if there is one, with the way back from it. Where the others were is kept in [behind]. */
@Composable
fun PageInFront(
    pages: Pages,
    behind: SaveableStateHolder,
    show: @Composable (Page) -> Unit,
) {
    val (id, page) = pages.top ?: return
    BackHandler { pages.back() }
    behind.SaveableStateProvider(id) { show(page) }
    AskToLeave(pages)
    DisposableEffect(id) { onDispose { if (!pages.has(id)) behind.removeState(id) } }
}

@Composable
fun SharedPageScreen(
    app: Travelog,
    pages: Pages,
    page: SharedPage,
) = when (page) {
    is AllIdeasPage -> AllIdeasScreen(app, pages)
    is FindSharedPage -> FindSharedScreen(app, pages, page)
    is EditSharedPage -> EditSharedScreen(app, pages, page.id)
}

@Composable
fun PageScreen(
    scope: TripScope,
    page: Page,
) = when (page) {
    is Page.Search -> SearchScreen(scope, page)
    is Page.Suggestions -> SuggestionsScreen(scope, page)
    is Page.NewIdea -> NewIdeaScreen(scope, page)
    is Page.EditIdea -> EditIdeaScreen(scope, page.id)
    is Page.InboxIdea -> InboxIdeaScreen(scope, page.itemId)
    is Page.Note -> NoteScreen(scope, page)
    is Page.NewStop -> NewStopScreen(scope, page)
    is Page.Documents -> DocumentsScreen(scope)
    is Page.TripNotes -> TripNotesScreen(scope)
    is Page.Todos -> TodosScreen(scope)
    is SharedPage -> SharedPageScreen(scope.app, scope.pages, page)
    is Page.EditTodo -> EditTodoScreen(scope, page.id)
}
