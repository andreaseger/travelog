package io.a6.travelog

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.lifecycle.lifecycleScope
import io.a6.travelog.ui.AppScreen
import io.a6.travelog.ui.QuietTheme
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (savedInstanceState == null) finishSignIn(intent)
        setContent { QuietTheme { AppScreen(travelog) } }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        finishSignIn(intent)
    }

    override fun onStart() {
        super.onStart()
        lifecycleScope.launch { travelog.resume() }
    }

    /** `travelog://signed-in?code=…`, from the browser. */
    private fun finishSignIn(intent: Intent) {
        val link = intent.data?.takeIf { intent.action == Intent.ACTION_VIEW && it.host == "signed-in" } ?: return
        link.getQueryParameter("code")?.let(travelog::finishSignIn)
    }
}
