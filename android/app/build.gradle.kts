plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Signing key: a keystore given by the GitHub secrets APK_KEYSTORE_B64 etc. (see docs/android.md), the same key for
// every build. Without it (local builds), the debug key; the CI workflow refuses to publish without the secrets, since an
// APK signed with another key does not install over the previous one.
val keystore = System.getenv("APK_KEYSTORE")?.takeIf { it.isNotBlank() && file(it).exists() }

android {
    namespace = "com.yann.photosmeta"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.yann.photosmeta"
        minSdk = 29
        targetSdk = 35
        versionCode = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
        versionName = "1.0." + (System.getenv("GITHUB_RUN_NUMBER") ?: "0")
        ndk { abiFilters += (System.getenv("APK_ABIS") ?: "arm64-v8a").split(",") } // native code: ONNX Runtime (emulator: x86_64)
    }

    signingConfigs {
        if (keystore != null) create("release") {
            storeFile = file(keystore)
            storePassword = System.getenv("APK_KEYSTORE_PASSWORD")
            keyAlias = System.getenv("APK_KEY_ALIAS")
            keyPassword = System.getenv("APK_KEY_PASSWORD")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = if (keystore != null) signingConfigs.getByName("release") else signingConfigs.getByName("debug")
        }
    }

    buildFeatures { buildConfig = true }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.microsoft.onnxruntime:onnxruntime-android:1.22.0")
    implementation("androidx.work:work-runtime:2.9.1")
}
