plugins {
    alias(libs.plugins.android.application) apply false
    // AGP brings its own Kotlin; these pin the version of the compiler plugins to it.
    alias(libs.plugins.kotlin.compose) apply false
    alias(libs.plugins.kotlin.serialization) apply false
}
