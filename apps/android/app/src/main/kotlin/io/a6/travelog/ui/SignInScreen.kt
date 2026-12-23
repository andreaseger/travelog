package io.a6.travelog.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import io.a6.travelog.data.Travelog

@Composable
fun SignInScreen(app: Travelog) {
    val context = LocalContext.current
    var server by rememberSaveable { mutableStateOf(app.lastServer) }
    var wrong by rememberSaveable { mutableStateOf(false) }

    fun signIn() {
        val page = app.startSignIn(server)
        wrong = page == null
        if (page != null) context.open(page.toUri())
    }
    Column(
        Modifier.fillMaxSize().padding(Side),
        Arrangement.spacedBy(16.dp, androidx.compose.ui.Alignment.CenterVertically),
    ) {
        Heading("Travelog", style = Type.h1)
        Quiet("The address of your Travelog server. You sign in there in the browser, then come back here.")
        TextField(
            server,
            { server = it },
            Modifier.fillMaxWidth(),
            label = { Text("Server") },
            placeholder = { Text("travelog.example.com") },
            isError = wrong,
            supportingText = if (wrong) ({ Text("Enter an address like travelog.example.com, with https") }) else null,
            singleLine = true,
            keyboardOptions =
                KeyboardOptions(
                    keyboardType = KeyboardType.Uri,
                    imeAction = ImeAction.Go,
                    autoCorrectEnabled = false,
                ),
            keyboardActions = KeyboardActions(onGo = { signIn() }),
        )
        Action("Sign in", Modifier.fillMaxWidth(), Weight.PRIMARY, onClick = ::signIn)
    }
}
