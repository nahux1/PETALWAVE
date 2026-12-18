package com.petalwave.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.drawable.Icon
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Handler
import android.os.Looper
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import org.json.JSONObject
import java.net.URL

// servicio en primer plano: mantiene Petalwave sonando con la pantalla apagada y muestra la canción
// en la notificación y en la pantalla bloqueada, con anterior / play-pausa / siguiente y la barra de tiempo
class PlayerService : Service(), SensorEventListener {
    companion object {
        @Volatile var instance: PlayerService? = null
        // la interfaz avisa qué suena (ver NativeBridge.media)
        fun update(json: String) { instance?.apply(json) }
        // la letra con tiempos de la canción que suena: la línea que se canta va en la pantalla bloqueada
        fun lyrics(json: String) { instance?.let { s -> s.ui.post { s.setLyrics(json) } } }
        // sensores: "dar vuelta el celu pausa" y "modo correr" (cuenta pasos con el acelerómetro, sin permisos)
        fun sensors(flip: Boolean, run: Boolean, sleep: Boolean) { instance?.let { s -> s.ui.post { s.flipOn = flip; s.runOn = run; s.sleepOn = sleep; s.syncSensors() } } }
    }
    private val ui = Handler(Looper.getMainLooper())

    private var lock: PowerManager.WakeLock? = null
    private lateinit var session: MediaSession
    private var title = "Petalwave"; private var artist = "sin reproducir"; private var playing = false; private var liked = false; private var shuffle = false
    private var pos = 0L; private var posAt = 0L; private var dur = 0L; private var art: Bitmap? = null; private var artUrl = ""

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        instance = this
        session = MediaSession(this, "petalwave").apply {
            setCallback(object : MediaSession.Callback() {
                // play y pausa por separado: con "toggle", un "play" que llega mientras ya suena (auriculares,
                // Bluetooth, el sistema) pausaba la canción justo cuando estaba cargando
                override fun onPlay() = MainActivity.cmd("play")
                override fun onPause() = MainActivity.cmd("pause")
                override fun onSkipToNext() = MainActivity.cmd("next")
                override fun onSkipToPrevious() = MainActivity.cmd("prev")
                override fun onSeekTo(p: Long) = MainActivity.cmd("seek:" + (p / 1000.0))
            })
            isActive = true
        }
        if (Build.VERSION.SDK_INT >= 26) {
            getSystemService(NotificationManager::class.java).createNotificationChannel(
                NotificationChannel("play", "Reproducción", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            "salir" -> {
                stopForeground(true); stopSelf()
                android.os.Process.killProcess(android.os.Process.myPid())
                return START_NOT_STICKY
            }
            "toggle", "next", "prev" -> { MainActivity.cmd(intent.action!!); return START_STICKY }
        }
        val n = build()
        if (Build.VERSION.SDK_INT >= 29) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK) else startForeground(1, n)
        if (lock == null) {
            lock = (getSystemService(POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "petalwave:play").apply { setReferenceCounted(false); acquire() }
        }
        Thread { App.ctx.startServer() }.start()
        return START_STICKY
    }

    private fun pi(action: String, code: Int) =
        PendingIntent.getService(this, code, Intent(this, PlayerService::class.java).setAction(action), PendingIntent.FLAG_IMMUTABLE)

    private fun build(): Notification {
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE)
        val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, "play") else Notification.Builder(this)
        fun act(icon: Int, label: String, action: String, code: Int) =
            Notification.Action.Builder(Icon.createWithResource(this, icon), label, pi(action, code)).build()
        b.setSmallIcon(R.drawable.ic_note)
            .setContentTitle(title)
            .setContentText(if (line.isNotBlank()) "♪ $line" else artist)
            .setLargeIcon(art)
            .setContentIntent(open)
            .setOngoing(playing)
            .setShowWhen(false)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(act(android.R.drawable.ic_media_previous, "Anterior", "prev", 2))
            .addAction(act(if (playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play, if (playing) "Pausa" else "Play", "toggle", 3))
            .addAction(act(android.R.drawable.ic_media_next, "Siguiente", "next", 4))
            .addAction(act(android.R.drawable.ic_menu_close_clear_cancel, "Salir", "salir", 5))
            .setStyle(Notification.MediaStyle().setMediaSession(session.sessionToken).setShowActionsInCompactView(0, 1, 2))
        return b.build()
    }

    private fun apply(json: String) {
        try {
            val j = JSONObject(json)
            title = j.optString("title").ifEmpty { "Petalwave" }
            artist = j.optString("artist").ifEmpty { if (j.optString("title").isEmpty()) "sin reproducir" else "" }
            playing = j.optBoolean("playing")
            liked = j.optBoolean("liked")
            shuffle = j.optBoolean("shuffle")
            pos = (j.optDouble("pos", 0.0) * 1000).toLong(); posAt = SystemClock.elapsedRealtime()
            dur = (j.optDouble("dur", 0.0) * 1000).toLong()
            val cover = j.optString("cover")
            if (cover != artUrl) {
                artUrl = cover; art = null
                if (cover.isNotEmpty()) Thread {
                    art = try { smallCover(App.conn(cover).inputStream.use { it.readBytes() }) } catch (_: Exception) { null }
                    publish()
                }.start()
            }
            line = lineAt(now()); publish()
            syncSensors(); lyricTick()
        } catch (_: Exception) { }
    }

    // ---------- 🎤 letra en la pantalla bloqueada ----------
    // la interfaz manda todas las líneas con su tiempo una vez por canción; el servicio las va cambiando solo
    // (con la pantalla apagada el WebView casi no corre, así que no se le puede pedir línea por línea)
    private var lyrT = LongArray(0); private var lyrS = emptyArray<String>(); private var line = ""
    private fun now() = if (playing) pos + (SystemClock.elapsedRealtime() - posAt) else pos
    private fun lineAt(ms: Long): String { var i = -1; for (k in lyrT.indices) { if (lyrT[k] <= ms + 150) i = k else break }; return if (i >= 0) lyrS[i] else "" }
    private fun setLyrics(json: String) {
        try {
            val a = org.json.JSONArray(json)
            lyrT = LongArray(a.length()) { (a.getJSONArray(it).getDouble(0) * 1000).toLong() }
            lyrS = Array(a.length()) { a.getJSONArray(it).getString(1) }
        } catch (_: Exception) { lyrT = LongArray(0); lyrS = emptyArray() }
        line = lineAt(now()); publish(widget = false); lyricTick()
    }
    private val lyrRun = Runnable { lyricTick() }
    private fun lyricTick() {
        ui.removeCallbacks(lyrRun)
        if (!playing || lyrT.isEmpty()) return
        val l = lineAt(now()); if (l != line) { line = l; publish(widget = false) }
        // la próxima vez: justo cuando empieza la línea siguiente
        val t = now(); val nx = lyrT.firstOrNull { it > t + 150 } ?: return
        ui.postDelayed(lyrRun, (nx - 150 - t).coerceIn(80, 10_000))
    }

    // ---------- sensores: dar vuelta el celu y contar pasos ----------
    private var flipOn = false; private var runOn = false; private var listening = false
    private var downSince = 0L; private var upSince = 0L; private var flipPaused = false
    private var gAvg = 9.8; private var lastStep = 0L; private val steps = ArrayDeque<Long>(); private var lastCad = 0L
    // 😴 dormirte con música: de noche, si el celu queda quieto 20 minutos mientras suena, la interfaz baja la música
    // de a poco y pausa ("sleepy"). Si se mueve mientras baja, sigue normal ("awake").
    private var sleepOn = false; private var lastMove = 0L; private var sleepSent = false
    private val px = FloatArray(3); private var fast = false
    private fun syncSensors() {
        val want = (flipOn && (playing || flipPaused)) || (runOn && playing) || (sleepOn && playing)
        val wantFast = flipOn || runOn   // dormir no necesita mirar rápido (gasta menos batería)
        if (want == listening && (!want || wantFast == fast)) return
        val sm = getSystemService(SENSOR_SERVICE) as SensorManager
        val acc = sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) ?: return
        if (listening) sm.unregisterListener(this)
        if (want) { sm.registerListener(this, acc, if (wantFast) SensorManager.SENSOR_DELAY_GAME else SensorManager.SENSOR_DELAY_NORMAL); lastMove = SystemClock.elapsedRealtime(); sleepSent = false }
        else { flipPaused = false; steps.clear() }
        listening = want; fast = wantFast
    }
    private fun nightNow(): Boolean { val h = java.util.Calendar.getInstance().get(java.util.Calendar.HOUR_OF_DAY); return h >= 21 || h < 7 }
    override fun onAccuracyChanged(s: Sensor?, a: Int) {}
    override fun onSensorChanged(e: SensorEvent) {
        val x = e.values[0]; val y = e.values[1]; val z = e.values[2]; val t = SystemClock.elapsedRealtime()
        if (sleepOn) {
            // movimiento = cambio de más de 0,35 m/s² en algún eje respecto de la lectura anterior (respirar o un auto que pasa no alcanza)
            val moved = Math.abs(x - px[0]) > 0.35f || Math.abs(y - px[1]) > 0.35f || Math.abs(z - px[2]) > 0.35f
            px[0] = x; px[1] = y; px[2] = z
            if (moved) { lastMove = t; if (sleepSent) { sleepSent = false; MainActivity.cmd("awake") } }
            else if (playing && !sleepSent && nightNow() && t - lastMove > 20 * 60_000) { sleepSent = true; MainActivity.cmd("sleepy") }
        }
        if (flipOn) {
            // boca abajo (pantalla contra la mesa) y quieto un segundo: pausa. Al levantarlo, sigue.
            val g = Math.sqrt((x * x + y * y + z * z).toDouble())
            val still = Math.abs(g - 9.8) < 1.2
            if (z < -8.3 && still) { if (downSince == 0L) downSince = t } else downSince = 0
            if (z > -3) { if (upSince == 0L) upSince = t } else upSince = 0
            if (playing && downSince > 0 && t - downSince > 1000) { flipPaused = true; downSince = 0; MainActivity.cmd("pause") }
            else if (flipPaused && upSince > 0 && t - upSince > 400) { flipPaused = false; upSince = 0; MainActivity.cmd("play") }
        }
        if (runOn && playing) {
            // un paso = un pico del largo de la aceleración bien por encima del promedio (como mínimo 0,25 s entre pasos)
            val g = Math.sqrt((x * x + y * y + z * z).toDouble())
            gAvg = gAvg * 0.95 + g * 0.05
            if (g - gAvg > 2.2 && t - lastStep > 250) { lastStep = t; steps.addLast(t) }
            while (steps.isNotEmpty() && t - steps.first() > 10_000) steps.removeFirst()
            if (t - lastCad > 5000) {
                lastCad = t
                val spm = if (steps.size >= 8) ((steps.size - 1) * 60_000.0 / (steps.last() - steps.first())).toInt() else 0
                MainActivity.cmd("cadence:$spm")
            }
        }
    }

    // carátula achicada a 512 px como máximo: la notificación, la pantalla bloqueada y el widget la reciben entera
    // cada vez que se actualizan (una de 1500 px pesa ~9 MB en memoria y se copia a cada uno)
    private fun smallCover(b: ByteArray): Bitmap? {
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(b, 0, b.size, o)
        var n = 1; while (maxOf(o.outWidth, o.outHeight) / (n * 2) >= 512) n *= 2
        val bm = BitmapFactory.decodeByteArray(b, 0, b.size, BitmapFactory.Options().apply { inSampleSize = n }) ?: return null
        val m = maxOf(bm.width, bm.height)
        return if (m <= 512) bm else Bitmap.createScaledBitmap(bm, bm.width * 512 / m, bm.height * 512 / m, true)
    }

    // widget = false: solo cambió la línea de la letra, que el widget de la pantalla de inicio no muestra
    @Synchronized
    private fun publish(widget: Boolean = true) {
        session.setMetadata(MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, if (line.isNotBlank()) "♪ $line" else artist)
            .putString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST, artist)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, dur)
            .putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, art)
            .build())
        session.setPlaybackState(PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or
                PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS or PlaybackState.ACTION_SEEK_TO)
            .setState(if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED, pos, if (playing) 1f else 0f, SystemClock.elapsedRealtime())
            .build())
        getSystemService(NotificationManager::class.java).notify(1, build())
        if (widget) PlayerWidget.push(this, title, artist, playing, art, liked, shuffle)   // el widget de la pantalla de inicio
    }

    override fun onDestroy() {
        instance = null
        ui.removeCallbacksAndMessages(null)
        if (listening) (getSystemService(SENSOR_SERVICE) as SensorManager).unregisterListener(this)
        PlayerWidget.push(this, "Petalwave", "tocá para abrir", false, null)
        session.release()
        lock?.release(); lock = null
        super.onDestroy()
    }
}
