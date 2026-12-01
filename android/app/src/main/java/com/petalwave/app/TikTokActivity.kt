package com.petalwave.app

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView

// me gusta de TikTok: TikTok dentro de Petalwave, con tu sesión (iniciás sesión vos; Petalwave no ve la contraseña).
// Se abre tu perfil, se toca la pestaña "Me gusta" y se baja hasta el final; ui/tiktok-page.js lee la lista tal
// como la carga la página y manda solo video + canción + artista, que vuelven a la interfaz como "tiktok:data:…".
class TikTokActivity : Activity() {
    companion object {
        @Volatile var onMsg: ((String) -> Unit)? = null
        const val LOGOUT = "logout"
        // versión de computadora: la de celular no muestra la pestaña "Me gusta"
        const val DESKTOP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
    }
    private lateinit var web: WebView
    private lateinit var title: TextView
    private var page = ""
    private var finished = false
    private var driving = false
    private var lastProfile = 0L

    private fun send(m: String) { onMsg?.invoke(m) }
    private fun finish(why: String) {
        if (finished) return
        finished = true
        send("tiktok:$why"); onMsg = null
        runOnUiThread { finish() }
    }

    inner class Bridge {
        @JavascriptInterface fun post(s: String) {
            if (finished || s.length > 4_000_000) return
            runOnUiThread {
                val host = Uri.parse(web.url ?: "").host ?: ""
                if (!host.endsWith("tiktok.com")) return@runOnUiThread
                send("tiktok:data:$s")
                when {
                    s.contains("\"k\":\"end\"") || (s.contains("\"k\":\"items\"") && s.contains("\"more\":false")) -> finish("done")
                    s.contains("\"k\":\"notab\"") -> finish("notab")
                }
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val cm = CookieManager.getInstance()
        cm.setAcceptCookie(true)
        if (intent.getBooleanExtra(LOGOUT, false)) {
            // cerrar la sesión de TikTok: se vencen sus cookies (las de Petalwave quedan)
            (cm.getCookie("https://www.tiktok.com") ?: "").split(";").forEach {
                val k = it.substringBefore('=').trim()
                if (k.isNotEmpty()) for (d in listOf("https://www.tiktok.com", "https://.tiktok.com")) cm.setCookie(d, "$k=; Max-Age=0; Path=/; Domain=.tiktok.com")
            }
            cm.flush()
        }
        web = WebView(this).apply {
            setBackgroundColor(Color.WHITE)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.saveFormData = false
            settings.userAgentString = DESKTOP_UA
            settings.useWideViewPort = true
            settings.loadWithOverviewMode = true
            cm.setAcceptThirdPartyCookies(this, true)
            addJavascriptInterface(Bridge(), "PetalwaveTikTok")
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean {
                    val s = req.url.scheme ?: ""
                    return !(s == "https" || s == "http")   // snssdk://, intent://… (abrir la app de TikTok) no
                }
                override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) { inject(view) }
                override fun onPageFinished(view: WebView, url: String) { inject(view); route(url) }
            }
        }
        title = TextView(this).apply {
            text = "❀ Me gusta de TikTok"; setTextColor(Color.parseColor("#F08A8F")); textSize = 15f
            layoutParams = LinearLayout.LayoutParams(0, -2, 1f)
        }
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.parseColor("#0B0708")); setPadding(28, 22, 28, 22)
            addView(title)
            addView(TextView(context).apply {
                text = "Cerrar"; setTextColor(Color.parseColor("#E8D9DA")); textSize = 14f; setPadding(24, 8, 8, 8)
                setOnClickListener { finish() }
            })
        }
        setContentView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(bar, LinearLayout.LayoutParams(-1, -2))
            addView(FrameLayout(context).apply { addView(web, FrameLayout.LayoutParams(-1, -1)) }, LinearLayout.LayoutParams(-1, 0, 1f))
        })
        // el script que lee la lista viene de la interfaz de Petalwave (el mismo que usa la versión de PC)
        Thread {
            page = try { App.conn("/ui/tiktok-page.js").inputStream.bufferedReader().readText() } catch (_: Exception) { "" }
            runOnUiThread {
                if (page.isEmpty()) { send("tiktok:err:no se pudo preparar la lectura"); finish("cancel"); return@runOnUiThread }
                web.loadUrl("https://www.tiktok.com/profile")
            }
        }.start()
    }

    private fun inject(view: WebView) {
        if (page.isNotEmpty() && (Uri.parse(view.url ?: "").host ?: "").endsWith("tiktok.com")) view.evaluateJavascript(page, null)
    }

    private fun route(url: String) {
        if (finished) return
        val u = Uri.parse(url)
        if (!(u.host ?: "").endsWith("tiktok.com")) return
        val path = u.path ?: ""
        if (path.startsWith("/@") && !driving) {
            driving = true
            send("tiktok:user:" + path.substring(2).substringBefore('/'))
            title.text = "❀ Leyendo tus me gusta… (dejá esta pantalla abierta)"
            web.evaluateJavascript("window.__pwDrive&&window.__pwDrive()", null)
        } else if (!path.startsWith("/@") && !path.contains("login") && !path.contains("signup") && System.currentTimeMillis() - lastProfile > 8000) {
            lastProfile = System.currentTimeMillis()
            val logged = (CookieManager.getInstance().getCookie("https://www.tiktok.com") ?: "").split(";").any { val k = it.substringBefore('=').trim(); k == "sessionid" || k == "sid_tt" }
            if (logged) web.loadUrl("https://www.tiktok.com/profile")
            else { title.text = "❀ Iniciá sesión en TikTok (Petalwave no ve tu contraseña)"; web.loadUrl("https://www.tiktok.com/login?redirect_url=https%3A%2F%2Fwww.tiktok.com%2Fprofile") }
        }
    }

    override fun onDestroy() {
        if (!finished) { finished = true; send("tiktok:cancel"); onMsg = null }
        web.destroy()
        super.onDestroy()
    }
}
