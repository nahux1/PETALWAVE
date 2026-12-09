import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.chaquo.python")
}

// la misma interfaz de Windows (index.html + ui/) y el puente de YouTube Music, copiados dentro del paquete de Python
val root = rootDir.parentFile
val pyPkg = file("src/main/python/petalwave")
val syncWww by tasks.registering(Copy::class) {
    from(root) { include("index.html", "version.json") }
    from(File(root, "ui")) { into("ui") }
    from(File(root, "build/icon.png"))
    into(File(pyPkg, "www"))
}
val syncBridge by tasks.registering(Copy::class) {
    from(File(root, "src/ytm_bridge.py"))
    into(pyPkg)
}
// la animación de entrada sola (assets/intro.html): el mismo dibujo y estilos de index.html y ui/app.css (entre las
// marcas <!--intro--> y /*intro*/). La app la muestra enseguida, mientras arranca el servidor interno.
val makeIntro by tasks.registering {
    val html = File(root, "index.html"); val css = File(root, "ui/app.css"); val out = file("src/main/assets/intro.html")
    inputs.files(html, css); outputs.file(out)
    doLast {
        val h = html.readText(); val c = css.readText()
        val a = h.indexOf("<!--intro-->"); val b = h.indexOf("<!--/intro-->"); val x = c.indexOf("/*intro*/"); val y = c.indexOf("/*/intro*/")
        require(a >= 0 && b > a && x >= 0 && y > x) { "faltan las marcas de la animación de entrada" }
        out.parentFile.mkdirs()
        out.writeText("<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><style>html,body{margin:0;height:100%;background:#0d0709;overflow:hidden}" +
            c.substring(x, y) + "</style></head><body>" + h.substring(a, b) + "</body></html>")
    }
}
tasks.named("preBuild") { dependsOn(syncWww, syncBridge, makeIntro) }
// las tareas de Chaquopy leen esa carpeta: que esperen a la copia
tasks.matching { it.name.contains("Python") }.configureEach { dependsOn(syncWww, syncBridge) }

// firma: android/keystore.properties (no se sube a GitHub)
val ks = Properties().apply { val f = rootProject.file("keystore.properties"); if (f.exists()) f.inputStream().use { load(it) } }

android {
    namespace = "com.petalwave.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.petalwave.app"
        minSdk = 24
        targetSdk = 34
        versionCode = 34
        versionName = "1.21.6"
        ndk { abiFilters += listOf("arm64-v8a", "x86_64") }
    }
    signingConfigs {
        create("release") {
            if (ks.isNotEmpty()) {
                storeFile = rootProject.file(ks.getProperty("storeFile"))
                storePassword = ks.getProperty("storePassword")
                keyAlias = ks.getProperty("keyAlias")
                keyPassword = ks.getProperty("keyPassword")
            }
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            if (ks.isNotEmpty()) signingConfig = signingConfigs.getByName("release")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

// motor nativo (beta) y Android Auto: Media3 de Google (ExoPlayer + sesiÃ³n de medios)
dependencies {
    implementation("androidx.media3:media3-exoplayer:1.4.1")
    implementation("androidx.media3:media3-session:1.4.1")
}

chaquopy {
    defaultConfig {
        version = "3.12"
        buildPython(System.getenv("PETALWAVE_BUILD_PYTHON") ?: "python")
        pip {
            install("yt-dlp>=2026.11.23")   // YouTube cambia seguido: siempre una versión que resuelva su verificación
            install("ytmusicapi")
            install("mutagen")
        }
        // la interfaz (www/) tiene que estar en archivos de verdad para que el servidor la sirva
        extractPackages("petalwave")
        pyc { src = false }
    }
}
