plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
    id("com.google.devtools.ksp")
}

val releaseKeystorePath = System.getenv("CLOSING_COUNT_KEYSTORE_PATH")
val releaseKeystorePassword = System.getenv("CLOSING_COUNT_KEYSTORE_PASSWORD")
val releaseKeyAlias = System.getenv("CLOSING_COUNT_KEY_ALIAS")
val releaseKeyPassword = System.getenv("CLOSING_COUNT_KEY_PASSWORD")
val demoKeystorePath = System.getenv("CLOSING_COUNT_DEMO_KEYSTORE_PATH")
val demoKeystorePassword = System.getenv("CLOSING_COUNT_DEMO_KEYSTORE_PASSWORD")
val demoKeyAlias = System.getenv("CLOSING_COUNT_DEMO_KEY_ALIAS")
val demoKeyPassword = System.getenv("CLOSING_COUNT_DEMO_KEY_PASSWORD")
val appVersionCode = providers.gradleProperty("versionCodeOverride").orNull?.toInt() ?: 10
val appVersionName = providers.gradleProperty("versionNameOverride").orNull ?: "0.1.2"
// Explicit QA-only second installation; release application identity never changes.
val qaPeer = providers.gradleProperty("closingQaPeer").orNull == "true"
val localDemo = providers.gradleProperty("closingLocalDemo").orNull == "true"
val localDemoTransport = providers.gradleProperty("closingLocalDemoTransport").orNull ?: "emulator"
if (localDemoTransport !in setOf("emulator", "usb")) {
    throw GradleException("closingLocalDemoTransport must be emulator or usb")
}
if (localDemoTransport == "usb" && !localDemo) {
    throw GradleException("USB demo transport requires closingLocalDemo=true")
}
if (localDemo && qaPeer) throw GradleException("Choose local demo or QA peer, not both")
if (localDemo && gradle.startParameter.taskNames.any { it.contains("release", ignoreCase = true) }) {
    throw GradleException("closingLocalDemo is restricted to debug local demonstration builds")
}
if (qaPeer && gradle.startParameter.taskNames.any { it.contains("release", ignoreCase = true) }) {
    throw GradleException("closingQaPeer is restricted to debug acceptance builds")
}
val hasReleaseSigning = listOf(
    releaseKeystorePath,
    releaseKeystorePassword,
    releaseKeyAlias,
    releaseKeyPassword,
).all { !it.isNullOrBlank() }
val hasDemoSigning = listOf(
    demoKeystorePath,
    demoKeystorePassword,
    demoKeyAlias,
    demoKeyPassword,
).all { !it.isNullOrBlank() }

if (
    gradle.startParameter.taskNames.any { it.contains("release", ignoreCase = true) } &&
    !hasReleaseSigning
) {
    throw GradleException(
        "Release signing belum dikonfigurasi. Lihat RELEASE.md untuk environment variable yang diperlukan.",
    )
}

gradle.taskGraph.whenReady {
    val packagesReleaseArtifact = allTasks.any {
        it.name == "packageRelease" || it.name == "bundleRelease"
    }
    if (packagesReleaseArtifact && !hasReleaseSigning) {
        throw GradleException(
            "Release artifact tidak boleh dibuat tanpa signing. Lihat RELEASE.md.",
        )
    }
    val packagesDemo = allTasks.any {
        it.name == "packageRecruiterDemo" || it.name == "bundleRecruiterDemo"
    }
    if (packagesDemo) {
        if (!hasDemoSigning) throw GradleException("Configure the dedicated Closing Count Demo signing key.")
        if (localDemo || qaPeer) throw GradleException("Local QA options cannot package Recruiter Demo.")
        val demoStore = file(requireNotNull(demoKeystorePath)).canonicalFile
        if (releaseKeystorePath != null && demoStore == file(releaseKeystorePath).canonicalFile) {
            throw GradleException("Closing Count Demo must use its own keystore.")
        }
    }
}

android {
    namespace = "com.closingcount.app"
    compileSdk {
        version = release(36) {
            minorApiLevel = 1
        }
    }

    defaultConfig {
        applicationId = "com.closingcount.app"
        minSdk = 26
        targetSdk = 36
        versionCode = appVersionCode
        versionName = appVersionName
        manifestPlaceholders["appLabel"] = "@string/app_name"
        manifestPlaceholders["allowBackup"] = "true"
        buildConfigField("String", "ONLINE_API_ORIGIN", "\"${providers.gradleProperty("closingApiOrigin").orNull ?: ""}\"")
        buildConfigField("boolean", "RECRUITER_DEMO", "false")

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        vectorDrawables.useSupportLibrary = true
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = file(requireNotNull(releaseKeystorePath))
                storePassword = releaseKeystorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
            }
        }
        if (hasDemoSigning) {
            create("recruiterDemo") {
                storeFile = file(requireNotNull(demoKeystorePath))
                storePassword = demoKeystorePassword
                keyAlias = demoKeyAlias
                keyPassword = demoKeyPassword
            }
        }
    }

    buildTypes {
        debug {
            if (qaPeer) applicationIdSuffix = ".qapeer"
            if (localDemo) {
                applicationIdSuffix = ".demo"
                versionNameSuffix = "-demo-local"
                manifestPlaceholders["appLabel"] = "Closing Count Demo"
            }
            val debugOrigin = if (localDemo) {
                if (localDemoTransport == "usb") "http://127.0.0.1:4372" else "http://10.0.2.2:4372"
            } else providers.gradleProperty("closingApiOrigin").orNull ?: "http://10.0.2.2:4371"
            buildConfigField("String", "ONLINE_API_ORIGIN", "\"$debugOrigin\"")
        }
        release {
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
        create("recruiterDemo") {
            applicationIdSuffix = ".recruiterdemo"
            versionNameSuffix = "-demo"
            manifestPlaceholders["appLabel"] = "Closing Count Demo"
            manifestPlaceholders["allowBackup"] = "false"
            buildConfigField("String", "ONLINE_API_ORIGIN", "\"https://demo-closing.exvelabs.com\"")
            buildConfigField("boolean", "RECRUITER_DEMO", "true")
            isDebuggable = false
            if (hasDemoSigning) signingConfig = signingConfigs.getByName("recruiterDemo")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        resources.excludes += "/META-INF/{AL2.0,LGPL2.1}"
    }
    sourceSets.getByName("androidTest").assets.srcDir("$projectDir/schemas")
}

ksp {
    arg("room.schemaLocation", "$projectDir/schemas")
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2026.06.00")
    implementation(composeBom)
    androidTestImplementation(composeBom)

    implementation("androidx.activity:activity-compose:1.12.1")
    implementation("androidx.core:core-ktx:1.17.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.9.4")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.9.4")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.9.4")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")

    val roomVersion = "2.8.4"
    implementation("androidx.room:room-runtime:$roomVersion")
    implementation("androidx.room:room-ktx:$roomVersion")
    ksp("androidx.room:room-compiler:$roomVersion")

    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.7.0")
    androidTestImplementation("androidx.room:room-testing:$roomVersion")
    androidTestImplementation("androidx.compose.ui:ui-test-junit4")

    debugImplementation("androidx.compose.ui:ui-tooling")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
}
