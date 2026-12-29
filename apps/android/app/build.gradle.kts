plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

// CI passes the version of a release, such as 2026.12.3; any other build is "dev".
val appVersion = providers.gradleProperty("appVersion").orNull
val keystore = providers.environmentVariable("SIGNING_KEYSTORE").orNull

android {
    namespace = "io.a6.travelog"
    compileSdk {
        version = release(37) { minorApiLevel = 2 }
    }

    defaultConfig {
        applicationId = "io.a6.travelog"
        minSdk = 33
        // 37 blocks servers on the home network until the app has asked for the permission.
        targetSdk = 36
        versionName = appVersion ?: "dev"
        // 2026.12.3 -> 20261203
        versionCode =
            appVersion?.split(".")?.map(String::toInt)?.let { (year, month, patch) ->
                (year * 100 + month) * 100 + patch
            } ?: 1
    }

    signingConfigs {
        if (keystore != null) {
            create("release") {
                storeFile = file(keystore)
                storePassword = providers.environmentVariable("SIGNING_PASSWORD").get()
                keyAlias = "travelog"
                keyPassword = storePassword
            }
        }
    }

    // Lint, tests and APK all use the release variant, so CI compiles the app once.
    testBuildType = "release"

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            manifestPlaceholders["linkScheme"] = "travelog-debug"
            // An emulator on a PC too.
            ndk.abiFilters += listOf("arm64-v8a", "x86_64")
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            manifestPlaceholders["linkScheme"] = "travelog"
            ndk.abiFilters += "arm64-v8a"
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            // Without the CI key the APK still installs, but can't update a CI build.
            signingConfig = signingConfigs.getByName(if (keystore != null) "release" else "debug")
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    // What the server sends and takes, checked from its side by apps/server/test/android-api.test.ts.
    sourceSets
        .getByName("test")
        .resources.directories
        .add("../../server/test/android-api")

    // The world's high-speed railways on the map, the same file as the server's.
    sourceSets
        .getByName("main")
        .assets.directories
        .add("../../server/data/high-speed-rail")

    // The widget is drawn in a test.
    testOptions.unitTests.isIncludeAndroidResources = true

    lint {
        warningsAsErrors = true
        // `mise run check` runs all of lint; a release build would run part of it again.
        checkReleaseBuilds = false
        disable +=
            setOf(
                // Update notices would break unrelated builds.
                "GradleDependency",
                "NewerVersionAvailable",
                "AndroidGradlePluginVersion",
                "OldTargetApi",
                // It runs on one phone, and the icons are Google's own.
                "ChromeOsAbiSupport",
                "VectorPath",
                "LogNotTimber",
            )
    }
}

dependencies {
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.material3)
    implementation(libs.activity.compose)
    implementation(libs.lifecycle.compose)
    implementation(libs.window)
    implementation(libs.coroutines.android)
    implementation(libs.serialization.json)
    implementation(libs.okhttp)
    implementation(libs.maplibre)

    testImplementation(libs.junit)
    testImplementation(libs.robolectric)
}
