package io.a6.travelog.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import io.a6.travelog.data.IdeaSource
import io.a6.travelog.data.json
import kotlinx.serialization.Serializable

/** A screen in front of a Trip's tabs, to find, write or change something. */
@Serializable
sealed interface Page {
    /** Finds an Idea or a new place, for a day, or for a Stop without saying which day. */
    @Serializable
    data class Search(
        val stopId: String? = null,
        val date: String? = null,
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
    ) : Page
}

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

    /** Back, by the user. */
    fun back() {
        if (!busy) close()
    }

    val top get() = all.lastOrNull()

    fun open(page: Page) {
        all = all + OpenPage(newKey(), page)
    }

    fun has(id: String) = all.any { it.id == id }

    fun close() {
        all = all.dropLast(1)
    }

    /** Back to the tabs. */
    fun closeAll() {
        all = emptyList()
    }
}

@Composable
fun rememberPages(): Pages {
    val saved = rememberSaveable { mutableStateOf("[]") }
    return remember(saved) { Pages(saved) }
}

@Composable
fun PageScreen(
    scope: TripScope,
    page: Page,
) = when (page) {
    is Page.Search -> SearchScreen(scope, page)
    is Page.NewIdea -> NewIdeaScreen(scope, page)
    is Page.EditIdea -> EditIdeaScreen(scope, page.id)
    is Page.InboxIdea -> InboxIdeaScreen(scope, page.itemId)
    is Page.Note -> NoteScreen(scope, page)
    is Page.NewStop -> NewStopScreen(scope, page)
}
