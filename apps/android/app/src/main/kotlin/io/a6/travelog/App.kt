package io.a6.travelog

import android.app.Application
import android.content.Context
import io.a6.travelog.data.Travelog

class App : Application() {
    lateinit var travelog: Travelog
        private set

    override fun onCreate() {
        super.onCreate()
        travelog = Travelog(this)
    }
}

val Context.travelog get() = (applicationContext as App).travelog
