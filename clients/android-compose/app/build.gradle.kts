plugins {
    id("com.android.application") version "8.7.2"
    id("org.jetbrains.kotlin.android") version "2.0.21"
    id("org.jetbrains.kotlin.plugin.compose") version "2.0.21"
    id("com.google.devtools.ksp") version "2.0.21-1.0.26"
}

android {
    namespace = "com.localboost.nativeapp"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.localboost.nativeapp"
        minSdk = 26
        targetSdk = 35
        versionCode = 20400
        versionName = "2.4.0-standalone"

        buildConfigField(
            "String",
            "CENTRAL_BACKEND_BASE_URL",
            "\"https://ais-dev-gcrimvoqaxc2hy6q52kzfw-628429809448.asia-east1.run.app\""
        )
    }

    signingConfigs {
        create("release") {
            storeFile = file(System.getenv("LOCALBOOST_KEYSTORE_PATH") ?: "keystore/localboost-release.jks")
            storePassword = System.getenv("LOCALBOOST_KEYSTORE_PASSWORD") ?: ""
            keyAlias = System.getenv("LOCALBOOST_KEY_ALIAS") ?: "localboost"
            keyPassword = System.getenv("LOCALBOOST_KEY_PASSWORD") ?: ""
        }
    }

    buildTypes {
        getByName("debug") {
            isMinifyEnabled = false
            applicationIdSuffix = ".debug"
        }
        getByName("release") {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            signingConfig = signingConfigs.getByName("release")
        }
    }

    bundle {
        language { enableSplit = false }
        density { enableSplit = true }
        abi { enableSplit = true }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.10.01")
    implementation(composeBom)
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")

    // Offline-First Local Persistence: Room + SQLCipher AES-256 Encryption
    val roomVersion = "2.6.1"
    implementation("androidx.room:room-runtime:$roomVersion")
    implementation("androidx.room:room-ktx:$roomVersion")
    ksp("androidx.room:room-compiler:$roomVersion")
    implementation("net.zetetic:android-database-sqlcipher:4.5.4")
    implementation("androidx.sqlite:sqlite-ktx:2.4.0")

    // Android Keystore EncryptedSharedPreferences for Device Token & SQLCipher Passphrase
    implementation("androidx.security:security-crypto:1.1.0-alpha06")

    // Firebase Authentication for First-Launch Device Registration
    implementation(platform("com.google.firebase:firebase-bom:33.5.1"))
    implementation("com.google.firebase:firebase-auth-ktx")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-play-services:1.9.0")

    // Background Synchronisation: WorkManager + Coroutines
    implementation("androidx.work:work-runtime-ktx:2.9.1")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")

    // Central Backend REST API Client: Retrofit + OkHttp
    implementation("com.squareup.retrofit2:retrofit:2.11.0")
    implementation("com.squareup.retrofit2:converter-gson:2.11.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.squareup.okhttp3:logging-interceptor:4.12.0")
}


