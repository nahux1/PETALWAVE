// petalwave — servidor local (127.0.0.1): biblioteca musical, reproducción, descargas con yt-dlp,
// sincronización con YouTube Music, estadísticas, letras y playlists. Sin dependencias npm.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFile } = require('child_process');
const U = require('./src/util');
const { Library } = require('./src/library');
const { Downloads, AUDIO_FORMATS, VIDEO_QUALITIES } = require('./src/downloads');
const { Sync } = require('./src/sync');
const { Stats } = require('./src/stats');
const { Lyrics } = require('./src/lyrics');
const { Updater } = require('./src/update');
const { YtdlpUpdater, YtHealth } = require('./src/ytdlpup');
const { YTM } = require('./src/ytm');
const { Streamer } = require('./src/stream');
const { Spotify } = require('./src/spotify');
const { TikTok } = require('./src/tiktok');
const { Discord, PETALWAVE_APP_ID } = require('./src/discord');
const { Remote, newToken } = require('./src/remote');
const { GDrive } = require('./src/gdrive');
const { Cast } = require('./src/cast');

const PORT = +process.env.PORT || 3737;
const ROOT = __dirname;
// HOME: donde se guarda todo lo tuyo. En Windows es la misma carpeta de la app (como siempre);
// en Linux la app vive en un lugar de solo lectura (AppImage) y el lanzador pasa PW_HOME=~/.local/share/petalwave
const HOME = process.env.PW_HOME ? path.resolve(process.env.PW_HOME) : ROOT;
const DATA = path.join(HOME, 'data');
const OUT = HOME === ROOT ? path.join(ROOT, 'descargas') : (U.xdgDir('MUSIC', 'Música') ? path.join(U.xdgDir('MUSIC', 'Música'), 'Petalwave') : path.join(HOME, 'descargas'));
const UI = path.join(ROOT, 'ui');
fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
if (HOME !== ROOT) U.prepareHomeBin(ROOT, HOME);   // yt-dlp propio en HOME/bin, así se puede actualizar solo

const YTDLP = U.findBin('yt-dlp', ROOT, HOME);
const FFMPEG = U.findBin('ffmpeg', ROOT, HOME);
const FFPROBE = U.findBin('ffprobe', ROOT, HOME) || (FFMPEG && fs.existsSync(path.join(path.dirname(FFMPEG), U.IS_WIN ? 'ffprobe.exe' : 'ffprobe')) ? path.join(path.dirname(FFMPEG), U.IS_WIN ? 'ffprobe.exe' : 'ffprobe') : null);
const COOKIES_TXT = path.join(HOME, 'cookies.txt');
const SYNC_ARCHIVE = path.join(HOME, 'sync-archive.txt');

// ---------- eventos en vivo (una sola conexión SSE para toda la interfaz) ----------
const clients = new Set();
function broadcast(type, data) {
  const s = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of clients) c.write(s);
}
setInterval(() => { for (const c of clients) c.write(': ping\n\n'); }, 25000);

// ---------- ajustes ----------
const settings = new U.JsonStore(path.join(DATA, 'settings.json'), () => ({}));
const S = settings.data;
if (!Array.isArray(S.folders) || !S.folders.length) S.folders = [OUT];
if (!S.downloadDir) S.downloadDir = OUT;
// videos (mp4): por defecto a la carpeta Descargas de Windows, así se encuentran fácil (ajustes → descargas)
function windowsDownloads() {
  if (!U.IS_WIN) return U.xdgDir('DOWNLOAD', 'Descargas') || U.xdgDir('DOWNLOAD', 'Downloads');
  try {
    const out = require('child_process').execFileSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Shell Folders', '/v', '{374DE290-123F-4565-9164-39C4925E467B}'], { encoding: 'utf8', windowsHide: true });
    const m = /REG_SZ\s+(.+)/.exec(out); if (m && fs.existsSync(m[1].trim())) return m[1].trim();
  } catch {}
  const d = path.join(require('os').homedir(), 'Downloads');
  return fs.existsSync(d) ? d : null;
}
if (typeof S.videoToDownloads !== 'boolean') S.videoToDownloads = true;
if (!S.videoDir || !fs.existsSync(S.videoDir)) S.videoDir = windowsDownloads() || S.downloadDir;
if (!S.concurrency) S.concurrency = 2;
// letras online activadas por defecto (2.2): así funcionan sin archivos .lrc
if (typeof S.lyricsOnline !== 'boolean' || !S.lyricsV2) { S.lyricsOnline = true; S.lyricsV2 = true; }
if (!S.ui || typeof S.ui !== 'object') S.ui = {};
settings.save(true);
const getSettings = () => S;

let cookieExpired = false;

// ---------- módulos ----------
const library = new Library({ dataDir: DATA, getFolders: () => S.folders.filter((f) => fs.existsSync(f)), ffprobe: FFPROBE, ffmpeg: FFMPEG, broadcast });
const downloads = new Downloads({
  ytdlp: YTDLP, ffmpeg: FFMPEG, dataDir: DATA, cookiesTxt: COOKIES_TXT, archive: SYNC_ARCHIVE, settings: getSettings, broadcast,
  onFile: (f) => {
    // si la carpeta de descargas no está en la biblioteca, igual se agrega el archivo puntual
    // los videos que van a Descargas de Windows quedan fuera de las carpetas de música: se recuerdan igual
    library.addFile(f, { keep: true });
  },
  onCookieExpired: () => { cookieExpired = true; broadcast('cookies', { has: fs.existsSync(COOKIES_TXT), expired: true }); },
});
const sync = new Sync({ root: HOME, ytdlp: YTDLP, cookiesTxt: COOKIES_TXT, downloads, library, broadcast });
const stats = new Stats({ dataDir: DATA, library });
const ytm = new YTM({ root: ROOT, cookiesTxt: COOKIES_TXT });
const streamer = new Streamer({ ytdlp: YTDLP, cookiesTxt: COOKIES_TXT, dataDir: DATA });
if (S.offlineMaxMB) streamer.setMax(S.offlineMaxMB);
// yt-dlp al día solo (una vez por día, o enseguida si YouTube empieza a fallar) + aviso en la interfaz
const ytdlpUp = new YtdlpUpdater({ root: ROOT, home: HOME, dataDir: DATA, ytdlp: YTDLP, broadcast });
streamer.health = new YtHealth({ broadcast, onBad: () => ytdlpUp.nudge() });
ytdlpUp.start();
const discord = new Discord();
// control remoto desde el celular (ajustes → control remoto): servidor aparte en la red de la casa, con clave
// vincular PC y celular (ajustes → vincular): el mismo servidor de la red, con otra clave (ver src/remote.js)
const LINK_FIELDS = ['id', 'title', 'artist', 'albumArtist', 'album', 'duration', 'ext', 'video', 'ytId', 'size', 'year', 'genre', 'trackNo', 'discNo', 'hasCover', 'added'];
const link = {
  key: () => (S.link && S.link.on ? S.link.key || '' : ''),
  library: () => library.list().map((t) => { const o = {}; for (const k of LINK_FIELDS) if (t[k] != null && t[k] !== '') o[k] = t[k]; return o; }),
  playlists: () => playlists.data.items,
  // el celular manda solo "crear" y "poner estas canciones" (nunca borra playlists)
  apply(ops) {
    const out = [];
    for (const o of ops) {
      if (!o || typeof o !== 'object') continue;
      if (o.create && typeof o.create === 'object') { out.push(playlistOp({ create: { name: o.create.name, tracks: o.create.tracks } })); continue; }
      if (typeof o.id !== 'string' || !Array.isArray(o.set)) continue;
      if (o.id === 'liked' && !playlists.data.items.some((x) => x.id === 'liked')) { const now = Date.now(); playlists.data.items.unshift({ id: 'liked', name: 'Me gusta', liked: true, tracks: [], created: now, updated: now }); }
      if (!playlists.data.items.some((x) => x.id === o.id)) continue;
      // lo que ya estaba en la playlist se respeta aunque el archivo no esté ahora (disco desconectado, etc.)
      const pl = playlists.data.items.find((x) => x.id === o.id), prev = new Set(pl.tracks);
      pl.tracks = [...new Set(o.set.filter((id) => typeof id === 'string' && (okId(id) || prev.has(id))))];
      pl.updated = Date.now();
      out.push(pl);
    }
    playlists.save();
    broadcast('pl', {});
    return out;
  },
};
const remote = new Remote({ port: +process.env.PW_REMOTE_PORT || 3738, mainPort: PORT, page: path.join(UI, 'remote.html'), broadcast, link });
const lanWanted = () => !!((S.remote && S.remote.on && S.remote.token) || (S.link && S.link.on && S.link.key));
if (lanWanted()) remote.start((S.remote && S.remote.on && S.remote.token) || '');
if (S.discord) discord.configure(S.discordId || PETALWAVE_APP_ID);   // la aplicación de Petalwave, salvo que pongas la tuya
const spotify = new Spotify({ dataDir: DATA, port: PORT, ytm, broadcast });
const tiktok = new TikTok({ dataDir: DATA, ytdlp: YTDLP });
// cuenta de Petalwave (= tu cuenta de Google): playlists y ♥ guardados en tu Google Drive (ver src/gdrive.js)
const gdrive = new GDrive({ dataDir: DATA, port: PORT, clientFile: path.join(UI, 'google-client.json') });
const callbackPage = (ok, msg, what = 'Spotify', color = '#1db954') => `<!doctype html><meta charset="utf-8"><title>petalwave · ${what}</title>
<body style="margin:0;height:100vh;display:grid;place-items:center;background:#0b0708;color:#ece6e6;font:15px 'JetBrains Mono',Consolas,monospace">
<div style="text-align:center;max-width:520px;padding:30px;border:1.5px solid ${ok ? color : '#d23a43'};border-radius:10px">
<div style="font-size:42px">${ok ? '❀' : '✖'}</div><h2 style="color:${ok ? color : '#f08a8f'}">${ok ? what + ' conectado' : 'no se pudo conectar'}</h2>
<p>${msg}</p><p style="color:#9a8a8b">ya podés cerrar esta pestaña y volver a petalwave.</p></div></body>`;
const lyrics = new Lyrics({ dataDir: DATA, library, ffprobe: FFPROBE, settings: getSettings, ytm });
const updater = new Updater({ root: ROOT, home: HOME, dataDir: DATA, broadcast });
const cast = new Cast({ dataDir: DATA, broadcast });   // radios y podcasts

// marca cada resultado de YouTube Music con la canción local si ya la tenés (por ID de YouTube o por artista + título)
function annotate(list) {
  const byYt = new Map(), byKey = new Map();
  for (const t of library.list()) {
    if (t.ytId) byYt.set(t.ytId, t.id);
    byKey.set(U.normalize(t.title), byKey.get(U.normalize(t.title)) || []).get(U.normalize(t.title)).push(t);
  }
  for (const it of list || []) {
    if (!it || !it.videoId) continue;
    if (it.thumb) streamer.thumbs.set(it.videoId, it.thumb);
    let local = byYt.get(it.videoId) || null;
    if (!local) {
      const cands = byKey.get(U.normalize(it.title)) || [];
      const ar = U.normalize((it.artists || [])[0] || '');
      const m = cands.find((t) => !ar || U.normalize(t.artist).includes(ar) || U.normalize(t.name).includes(ar));
      if (m) local = m.id;
    }
    it.local = local;
  }
  return list;
}
const annotateList = (o) => { if (o && o.tracks) annotate(o.tracks); return o; };
const ytmErr = (res, e) => U.json(res, e.auth ? 401 : 502, { error: e.message, auth: !!e.auth });
const playlists = new U.JsonStore(path.join(DATA, 'playlists.json'), () => ({ items: [] }));
// gustos: señales de escucha (escuchada entera, saltada, me gusta, "no me interesa"…) para las recomendaciones (ui/js/taste.js)
const { Recognizer } = require('./src/recognize');
const recognizer = new Recognizer({ dataDir: DATA });
const taste = new U.JsonStore(path.join(DATA, 'taste.json'), () => ({ events: [] }));
// canciones reconocidas con «¿qué suena?» (también quedan en la ventana; acá no se pierden y las usa la playlist)
const recogStore = new U.JsonStore(path.join(DATA, 'recognized.json'), () => ({ items: [] }));
const cleanRecog = (r) => (r && typeof r === 'object' && r.title && +r.at > 0 ? { at: +r.at, title: String(r.title).slice(0, 200), artist: String(r.artist || '').slice(0, 200), album: String(r.album || '').slice(0, 200), year: String(r.year || '').slice(0, 4), art: /^https:\/\//.test(r.art || '') ? String(r.art).slice(0, 500) : '', link: /^https:\/\//.test(r.link || '') ? String(r.link).slice(0, 500) : '', videoId: /^[\w-]{11}$/.test(r.videoId || '') ? r.videoId : undefined, by: String(r.by || '').slice(0, 20) } : null);
// estadísticas: una sola vez se suman las escuchas online de antes (ver Stats.backfill)
try { const n = stats.backfill(taste.data.events); if (n) console.log(`  estadísticas: ${n} escuchas online de antes`); } catch (e) { console.log('  estadísticas:', e.message); }
const TASTE_KINDS = new Set(['play', 'skip', 'like', 'unlike', 'nope', 'pl', 'seed']);
const cleanEvent = (e) => {
  if (!e || !TASTE_KINDS.has(e.k)) return null;
  const s = (v, n) => (v == null ? undefined : String(v).slice(0, n));
  const num = (v) => (Number.isFinite(+v) ? Math.round(+v) : undefined);
  return { t: Math.min(Date.now(), num(e.t) || Date.now()), k: e.k, id: s(e.id, 40), yt: /^[\w-]{11}$/.test(e.yt || '') ? e.yt : undefined,
    a: s(e.a, 120), ti: s(e.ti, 200), g: s(e.g, 60), y: num(e.y), s: num(e.s), d: num(e.d) };
};

// ---------- CPU / RAM ----------
function cpuSnap() { let idle = 0, total = 0; for (const c of os.cpus()) { for (const k in c.times) total += c.times[k]; idle += c.times.idle; } return { idle, total }; }
let lastCpu = cpuSnap();
const nodeMem = () => Math.round(process.memoryUsage().rss / 1048576);
let appMemory = { appMem: nodeMem(), appMemComplete: process.platform !== 'win32', appMemParts: [{ name: 'Node.js', mb: nodeMem() }] };
let appMemoryAt = 0, appMemoryRunning = false;
function refreshAppMemory() {
  if (process.platform !== 'win32') {
    const mb = nodeMem();
    appMemory = { appMem: mb, appMemComplete: true, appMemParts: [{ name: 'Node.js', mb }] };
    return;
  }
  // abrir PowerShell cuesta (en una PC vieja, segundos de procesador y ~60 MB): como mucho cada 30 s, o cada 2 min si el equipo es modesto
  if (appMemoryRunning || Date.now() - appMemoryAt < (LOW_HW ? 120000 : 30000)) return;
  appMemoryRunning = true;
  const script = `$ErrorActionPreference='Stop'; $ps=@(Get-CimInstance Win32_Process); $byId=@{}; foreach($p in $ps){$byId[[int]$p.ProcessId]=$p}; $root=${process.pid}; $parent=${process.ppid}; if($byId.ContainsKey($parent) -and $byId[$parent].Name -ieq 'petalwave.exe'){$root=$parent}; $ids=New-Object 'System.Collections.Generic.List[int]'; [void]$ids.Add([int]$root); do{$old=$ids.Count; foreach($p in $ps){if($ids.Contains([int]$p.ParentProcessId) -and !$ids.Contains([int]$p.ProcessId)){[void]$ids.Add([int]$p.ProcessId)}}}while($ids.Count -gt $old); [void]$ids.Remove([int]$PID); $rows=@(foreach($id in $ids){$p=Get-Process -Id $id -ErrorAction SilentlyContinue; if($p){[pscustomobject]@{name=$p.ProcessName;mb=[Math]::Round($p.WorkingSet64/1MB,1)}}}); ConvertTo-Json -InputObject $rows -Compress`;
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 8000, maxBuffer: 1024 * 1024 }, (err, stdout) => {
    appMemoryAt = Date.now();
    appMemoryRunning = false;
    if (err) {
      console.warn('no se pudo medir la memoria de todos los procesos de Petalwave:', err.message);
      const mb = nodeMem();
      appMemory = { appMem: mb, appMemComplete: false, appMemParts: [{ name: 'Node.js', mb }], appMemNote: 'no se pudo consultar los procesos (' + String(err.message || '').slice(0, 80) + ')' };
      return;
    }
    try {
      const rows = JSON.parse(stdout || '[]');
      const grouped = new Map();
      for (const row of [].concat(rows || [])) grouped.set(row.name, (grouped.get(row.name) || 0) + (+row.mb || 0));
      const parts = [...grouped].map(([name, mb]) => ({ name, mb: Math.round(mb * 10) / 10 }));
      // ¿quedó adentro la ventana? (petalwave.exe con su WebView2). Si Node se abrió aparte (pruebas, navegador),
      // la ventana no es "hija" y la cifra sería solo la de Node: se marca como parcial y se dice por qué
      const hasWindow = parts.some((p) => /^(petalwave|msedgewebview2)$/i.test(p.name));
      appMemory = { appMem: Math.round(parts.reduce((sum, p) => sum + p.mb, 0) * 10) / 10, appMemComplete: hasWindow, appMemParts: parts, appMemNote: hasWindow ? '' : 'la ventana no está en el árbol de procesos de Node: solo se mide el servidor' };
    } catch (e) {
      console.warn('no se pudo interpretar el uso de memoria de Petalwave:', e.message);
      const mb = nodeMem();
      appMemory = { appMem: mb, appMemComplete: false, appMemParts: [{ name: 'Node.js', mb }] };
    }
  });
}
function pactl(args) {
  return new Promise((ok) => execFile('pactl', args, { timeout: 2500, env: { ...process.env, LC_ALL: 'C' }, maxBuffer: 1024 * 1024 }, (e, out) => ok(e ? '' : String(out))));
}
async function audioOut() {
  if (process.platform !== 'linux') return { supported: false };
  const sink = (await pactl(['get-default-sink'])).trim();
  if (!sink) return { supported: false };
  const all = await pactl(['list', 'sinks']), block = all.split(/\n(?=Sink #)/).find((b) => b.includes('Name: ' + sink + '\n')) || '';
  const desc = (block.match(/\n\s*Description: (.+)/) || [])[1] || sink;
  const port = (block.match(/\n\s*Active Port: (.+)/) || [])[1] || '';
  const portName = port ? ((block.match(new RegExp('\\n\\s*' + port.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ': ([^(\\n]+)')) || [])[1] || '').trim() : '';
  return { supported: true, id: sink + (port ? '#' + port : ''), name: (desc + (portName && !/bluez/.test(sink) ? ' · ' + portName : '')).slice(0, 80) };
}
// memoria total: la del equipo o, si Petalwave corre con un límite (contenedor, systemd), ese límite
function totalMem() {
  let t = os.totalmem();
  if (process.platform === 'linux') {
    try { const v = fs.readFileSync('/sys/fs/cgroup' + (fs.readFileSync('/proc/self/cgroup', 'utf8').split('\n').find((l) => l.startsWith('0::')) || '0::/').slice(3).trim() + '/memory.max', 'utf8').trim(); if (/^\d+$/.test(v) && +v < t) t = +v; } catch {}
  }
  return t;
}
// equipo modesto (4,5 GB o menos, o 2 núcleos o menos): el servidor hace menos trabajo de fondo
const LOW_HW = os.totalmem() <= 4.6 * 1024 ** 3 || os.cpus().length <= 2;
// light: solo lo que no cuesta nada (memoria total y núcleos), sin abrir PowerShell; lo usa ui/js/hw.js al arrancar
function sysStats(light) {
  if (light) return { ramTotal: Math.round(totalMem() / 1048576), cores: os.cpus().length, low: LOW_HW };
  const s = cpuSnap(), di = s.idle - lastCpu.idle, dt = s.total - lastCpu.total; lastCpu = s;
  refreshAppMemory();
  return {
    cpu: dt > 0 ? Math.round(100 * (1 - di / dt)) : 0, ram: Math.round(100 * (1 - os.freemem() / os.totalmem())),
    ramUsed: Math.round((os.totalmem() - os.freemem()) / 1048576), ramTotal: Math.round(totalMem() / 1048576),
    host: os.hostname(), appMem: appMemory.appMem, appMemComplete: appMemory.appMemComplete, appMemParts: appMemory.appMemParts, appMemNote: appMemory.appMemNote || '',
  };
}

// ---------- miniaturas de carátulas (opcionales: ajustes → rendimiento) ----------
// en las listas las carátulas se ven de 40 px pero se cargaban de 512: con la miniatura se decodifica ~16 veces menos
const THUMB = { t: 128, m: 256 };
const THUMB_DIR = path.join(DATA, 'covers', 'thumbs');
const thumbQ = new U.Limiter(2), thumbPending = new Map();
async function thumbOf(src, key, size) {
  const dst = path.join(THUMB_DIR, key + '-' + size + '.jpg');
  try { if (fs.statSync(dst).mtimeMs >= fs.statSync(src).mtimeMs) return dst; } catch {}
  if (!FFMPEG) return src;
  if (thumbPending.has(dst)) return thumbPending.get(dst);
  const job = thumbQ.run(async () => {
    fs.mkdirSync(THUMB_DIR, { recursive: true });
    const tmp = dst + '.tmp.jpg';
    await U.run(FFMPEG, ['-y', '-v', 'error', '-i', src, '-vf', `scale=${size}:${size}:force_original_aspect_ratio=increase,crop=${size}:${size}`, '-q:v', '4', '-frames:v', '1', tmp], { timeout: 15000 });
    try { fs.renameSync(tmp, dst); return dst; } catch { return src; }   // si ffmpeg falla, se usa la original
  }).finally(() => thumbPending.delete(dst));
  thumbPending.set(dst, job);
  return job;
}

// ---------- wallpaper ----------
// fondos: imágenes (gif animado incluido) y videos en loop (mp4 / webm)
const WP_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm' };
const WP_VIDEO = new Set(['mp4', 'webm']);
const findWallpaper = () => Object.values(WP_EXT).map((e) => path.join(HOME, 'wallpaper.' + e)).find((f) => fs.existsSync(f));

// ---------- playlists ----------
// ids válidos: canciones locales o canciones online de YouTube Music (yt_<videoId>)
const okId = (id) => !!library.get(id) || /^yt_[\w-]{11}$/.test(String(id));
function playlistOp(b) {
  const items = playlists.data.items;
  const find = (id) => { const p = items.find((x) => x.id === id); if (!p) throw new Error('No existe esa playlist'); return p; };
  const now = Date.now();
  if (b.create) {
    let pid = 'p' + now.toString(36);
    for (let n = 1; items.some((x) => x.id === pid); n++) pid = 'p' + now.toString(36) + n;   // varias en el mismo milisegundo (al juntar con el celular)
    const p = { id: pid, name: String(b.create.name || 'nueva playlist').slice(0, 80), tracks: (b.create.tracks || []).filter(okId), created: now, updated: now };
    items.push(p);
    playlists.save();
    return p;
  }
  // "me gusta" propio de petalwave: una playlist fija (id "liked") que funciona sin cuenta
  if (b.like) {
    let l = items.find((x) => x.id === 'liked');
    if (!l) { l = { id: 'liked', name: 'Me gusta', liked: true, tracks: [], created: now, updated: now }; items.unshift(l); }
    const id = String(b.like.id || '');
    if (!okId(id)) throw new Error('Esa canción no se puede marcar');
    l.tracks = l.tracks.filter((x) => x !== id);
    if (b.like.on !== false) l.tracks.unshift(id);
    l.updated = now;
    playlists.save();
    return l;
  }
  const p = find(b.id);
  if (p.id === 'liked' && (b.delete || b.rename)) throw new Error('"Me gusta" no se puede borrar ni renombrar');
  if (b.rename) p.name = String(b.rename).slice(0, 80);
  if (b.add) for (const id of [].concat(b.add)) if (okId(id) && !p.tracks.includes(id)) p.tracks.push(id);
  if (b.remove) { const r = new Set([].concat(b.remove)); p.tracks = p.tracks.filter((id) => !r.has(id)); }
  // al reemplazar la lista se respetan las que ya estaban aunque su archivo no esté ahora (disco desconectado, etc.)
  if (Array.isArray(b.set)) { const prev = new Set(p.tracks); p.tracks = [...new Set(b.set.filter((id) => typeof id === 'string' && (okId(id) || prev.has(id))))]; }
  if (b.delete) playlists.data.items = items.filter((x) => x !== p);
  p.updated = now;
  playlists.save();
  return b.delete ? { deleted: true } : p;
}

// ---------- importar archivos arrastrados a la ventana ----------
function importUpload(req, res) {
  const raw = decodeURIComponent(String(req.headers['x-filename'] || 'archivo'));
  const name = path.basename(raw).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 180);
  const ext = path.extname(name).toLowerCase();
  if (!U.AUDIO_EXT.has(ext) && !U.VIDEO_EXT.has(ext)) return U.json(res, 400, { error: 'Formato no soportado: ' + (ext || 'sin extensión') });
  const dir = path.join(S.downloadDir, 'importados');
  fs.mkdirSync(dir, { recursive: true });
  let dst = path.join(dir, name), i = 1;
  while (fs.existsSync(dst)) dst = path.join(dir, `${path.basename(name, ext)} (${i++})${ext}`);
  const tmp = dst + '.part';
  const ws = fs.createWriteStream(tmp);
  let size = 0, aborted = false;
  req.on('data', (c) => { size += c.length; if (size > 2e9 && !aborted) { aborted = true; req.unpipe(ws); ws.destroy(); fs.rm(tmp, () => {}); U.json(res, 413, { error: 'Archivo muy grande (máx 2 GB)' }); } });
  req.pipe(ws);
  ws.on('finish', async () => {
    if (aborted) return;
    fs.renameSync(tmp, dst);
    const t = await library.addFile(dst);
    U.json(res, 200, { ok: true, track: t });
  });
  ws.on('error', (e) => { if (!aborted) U.json(res, 500, { error: e.message }); });
}

// ---------- archivos estáticos de la interfaz ----------
function serveStatic(res, rel) {
  const file = path.resolve(UI, rel);
  if (!file.startsWith(UI + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': U.MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
}
function serveImg(res, file) {
  res.writeHead(200, { 'Content-Type': U.MIME[path.extname(file).toLowerCase()] || 'image/jpeg', 'Cache-Control': 'max-age=86400' });
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

// ---------- rutas ----------
async function route(req, res) {
  const u = new URL(req.url, 'http://localhost');
  const p = u.pathname;
  const M = req.method;
  const body = () => U.readBody(req);
  const m = (re) => re.exec(p);
  let mm;

  if (p === '/' || p === '/index.html') {
    res.writeHead(200, { 'Content-Type': U.MIME['.html'], 'Cache-Control': 'no-cache' });
    return fs.createReadStream(path.join(ROOT, 'index.html')).pipe(res);
  }
  if (p.startsWith('/ui/')) return serveStatic(res, decodeURIComponent(p.slice(4)));
  if (p === '/icon.png' || p === '/favicon.ico') {
    const ic = path.join(ROOT, 'build', 'icon.png');
    return fs.existsSync(ic) ? serveImg(res, ic) : (res.writeHead(404), res.end());
  }

  // estado general
  if (p === '/api/status') return U.json(res, 200, {
    ytdlp: !!YTDLP, ffmpeg: !!FFMPEG, ffprobe: !!FFPROBE, out: S.downloadDir, platform: process.platform,
    cookiesTxt: fs.existsSync(COOKIES_TXT), cookieExpired, version: updater.current,
    formats: { audio: AUDIO_FORMATS, video: VIDEO_QUALITIES },
  });
  if (p === '/api/sys') return U.json(res, 200, sysStats(u.searchParams.get('light') === '1'));
  // 🎧 qué salida de audio está en uso (ui/js/devsound.js): en Linux, la predeterminada de PipeWire/PulseAudio y su puerto
  // (en la misma placa, auriculares y parlantes son puertos distintos). En Windows lo resuelve la interfaz
  if (p === '/api/audioout') return U.json(res, 200, await audioOut());
  // espacio libre donde se guardan las descargas (las automáticas paran antes de llenar el disco)
  if (p === '/api/disk') {
    try { const s = fs.statfsSync(S.downloadDir); return U.json(res, 200, { free: s.bavail * s.bsize, total: s.blocks * s.bsize }); }
    catch (e) { return U.json(res, 200, { free: null, error: e.message }); }
  }
  // el programa de escritorio pide un cierre ordenado (guarda todo antes de salir)
  // ---------- actualizaciones (GitHub Releases) ----------
  if (p === '/api/update' && M === 'GET') {
    try { return U.json(res, 200, await updater.check(u.searchParams.get('force') === '1')); }
    catch (e) { return U.json(res, 200, { current: updater.current, error: 'no se pudo consultar GitHub: ' + e.message }); }
  }
  if (p === '/api/update/apply' && M === 'POST') {
    try { return U.json(res, 200, await updater.apply()); } catch (e) { return U.json(res, 400, { error: e.message }); }
  }
  if (p === '/api/ytdlp' && M === 'GET') return U.json(res, 200, { ...ytdlpUp.info(), health: streamer.health.state() });
  if (p === '/api/ytdlp/check' && M === 'POST') {
    try { return U.json(res, 200, await ytdlpUp.check()); } catch (e) { return U.json(res, 200, { updated: false, error: e.message }); }
  }
  if (p === '/api/quit' && M === 'POST') { U.json(res, 200, { ok: true }); setTimeout(shutdown, 50); return; }
  if (p === '/api/stream') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write('retry: 2000\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }

  // ---------- control remoto desde el celular ----------
  if (p === '/api/remote' && M === 'GET') return U.json(res, 200, { ...remote.status(), on: !!(S.remote && S.remote.on && remote.server), urls: S.remote && S.remote.on ? remote.urls() : [] });
  if (p === '/api/remote/config' && M === 'POST') {
    const b = await body();
    S.remote = S.remote || {};
    if (b.regen === true || !S.remote.token) S.remote.token = newToken();
    S.remote.on = b.on === true;
    settings.save();
    remote.token = S.remote.on ? S.remote.token : '';
    if (b.regen === true) remote.stop();
    if (lanWanted()) await remote.start(); else remote.stop();
    return U.json(res, 200, { ...remote.status(), on: !!S.remote.on, token: S.remote.on ? S.remote.token : '' });
  }
  // ---------- vincular PC y celular ----------
  const linkStatus = () => { const st = remote.status(); return { on: !!(S.link && S.link.on), running: st.on, urls: st.urls, key: link.key(), name: os.hostname(), error: st.error, phone: remote.lastPhone, tracks: library.list().length }; };
  if (p === '/api/link' && M === 'GET') return U.json(res, 200, linkStatus());
  if (p === '/api/link/config' && M === 'POST') {
    const b = await body();
    S.link = S.link || {};
    if (b.regen === true || !S.link.key) S.link.key = newToken() + newToken();
    S.link.on = b.on === true;
    settings.save();
    if (b.regen === true) { remote.stop(); remote.lastPhone = null; }
    if (lanWanted()) await remote.start(); else remote.stop();
    return U.json(res, 200, linkStatus());
  }
  if (p === '/api/link/sendphone' && M === 'POST') { remote.sendToPhone = { at: Date.now() }; return U.json(res, 200, { ok: true, phone: remote.lastPhone }); }
  if (p === '/api/remote/state' && M === 'POST') { const b = await body(); if (b.state && typeof b.state === 'object') remote.setState(b.state); return U.json(res, 200, { ok: true }); }

  // ---------- Discord: "Escuchando …" en tu perfil ----------
  if (p === '/api/discord' && M === 'GET') return U.json(res, 200, { ...discord.status(), enabled: !!S.discord });
  if (p === '/api/discord/config' && M === 'POST') {
    const b = await body();
    S.discord = b.enabled === true;
    if (typeof b.clientId === 'string') S.discordId = b.clientId.trim().slice(0, 24);
    settings.save();
    discord.configure(S.discord ? S.discordId || PETALWAVE_APP_ID : '');
    return U.json(res, 200, { ...discord.status(), enabled: S.discord });
  }
  if (p === '/api/presence' && M === 'POST') {
    const b = await body();
    const a = b.activity && typeof b.activity === 'object' ? b.activity : null;
    if (a) {
      for (const k of ['title', 'artist', 'album', 'ytId']) a[k] = String(a[k] || '').slice(0, 200);
      if (/^[\w-]{11}$/.test(a.ytId)) { const th = streamer.thumbs.get(a.ytId); a.cover = /^https:\/\//.test(th || '') ? th : `https://i.ytimg.com/vi/${a.ytId}/hqdefault.jpg`; } else a.ytId = '';
    }
    if (S.discord) discord.set(a);
    return U.json(res, 200, { ok: true });
  }

  // ---------- sin internet ----------
  if (p === '/api/net' && M === 'GET') return U.json(res, 200, { online: await streamer.online(u.searchParams.get('force') === '1') });
  if (p === '/api/offline' && M === 'GET') return U.json(res, 200, streamer.offlineList());
  if (p === '/api/offline/save' && M === 'POST') { const b = await body(); return U.json(res, 200, { queued: streamer.offlineSave(Array.isArray(b.ids) ? b.ids.slice(0, 500) : []) }); }
  if (p === '/api/offline/remove' && M === 'POST') { const b = await body(); return U.json(res, 200, { removed: streamer.offlineRemove(Array.isArray(b.ids) ? b.ids : [], b.all === true) }); }
  if (p === '/api/offline/config' && M === 'POST') {
    const b = await body();
    if (+b.maxMB) { S.offlineMaxMB = Math.max(100, Math.min(100000, Math.round(+b.maxMB))); streamer.setMax(S.offlineMaxMB); settings.save(); }
    return U.json(res, 200, streamer.offlineList());
  }

  // ajustes (los de la interfaz también se guardan acá para no perderlos nunca)
  if (p === '/api/settings' && M === 'GET') return U.json(res, 200, S);
  if (p === '/api/settings' && M === 'POST') {
    const b = await body();
    if (b.__tooBig) return U.json(res, 413, { error: 'muy grande' });
    if (b.ui && typeof b.ui === 'object' && !Array.isArray(b.ui)) {
      // nombres de ajuste cortos y como mucho 1 MB en total (antes se podían guardar cientos de KB de basura que se cargan al abrir)
      const merged = { ...S.ui };
      for (const [k, v] of Object.entries(b.ui)) if (k.length <= 64 && k !== '__proto__') merged[k] = v;
      if (JSON.stringify(merged).length > 1024 * 1024) return U.json(res, 413, { error: 'ajustes demasiado grandes' });
      S.ui = merged;
    }
    if (typeof b.lyricsOnline === 'boolean') S.lyricsOnline = b.lyricsOnline;
    if (typeof b.lyricsYtm === 'boolean') S.lyricsYtm = b.lyricsYtm;
    if (b.concurrency) { S.concurrency = Math.max(1, Math.min(4, b.concurrency | 0)); downloads.pump(); }
    if (typeof b.videoToDownloads === 'boolean') S.videoToDownloads = b.videoToDownloads;
    const okDir = (v) => typeof v === 'string' && v.length < 500 && path.isAbsolute(v);   // nada de números, objetos ni rutas relativas
    if ((b.videoDir && !okDir(b.videoDir)) || (b.downloadDir && !okDir(b.downloadDir))) return U.json(res, 400, { error: 'Esa carpeta no es válida: elegila con el botón "cambiar"' });
    if (b.videoDir) {
      const d = path.resolve(String(b.videoDir));
      try { fs.mkdirSync(d, { recursive: true }); } catch { return U.json(res, 400, { error: 'No puedo usar esa carpeta' }); }
      S.videoDir = d;
    }
    if (b.downloadDir) {
      const d = path.resolve(String(b.downloadDir));
      try { fs.mkdirSync(d, { recursive: true }); } catch { return U.json(res, 400, { error: 'No puedo usar esa carpeta' }); }
      S.downloadDir = d;
    }
    settings.save();
    return U.json(res, 200, S);
  }

  // ---------- biblioteca ----------
  if (p === '/api/library' && M === 'GET') {
    return U.json(res, 200, { tracks: library.list(), plays: stats.playCounts(), scan: library.progress, folders: S.folders });
  }
  if (p === '/api/library/rescan' && M === 'POST') { library.scan(); return U.json(res, 200, { ok: true }); }
  if (p === '/api/library/folders' && M === 'POST') {
    const b = await body();
    if (b.add) {
      const d = path.resolve(String(b.add));
      if (!fs.existsSync(d) || !fs.statSync(d).isDirectory()) return U.json(res, 400, { error: 'Esa carpeta no existe' });
      if (!S.folders.some((f) => path.resolve(f).toLowerCase() === d.toLowerCase())) S.folders.push(d);
    }
    if (b.remove) {
      if (path.resolve(String(b.remove)).toLowerCase() === path.resolve(OUT).toLowerCase() && S.folders.length <= 1) return U.json(res, 400, { error: 'Es la única carpeta y ahí se guardan tus descargas: agregá otra antes de quitarla' });
      S.folders = S.folders.filter((f) => path.resolve(f).toLowerCase() !== path.resolve(String(b.remove)).toLowerCase());
    }
    if (!S.folders.length) S.folders = [OUT];
    settings.save();
    library.watch();
    library.scan();
    return U.json(res, 200, { folders: S.folders });
  }
  if (p === '/api/library/duplicates') return U.json(res, 200, { groups: library.duplicates() });
  if (p === '/api/import' && M === 'POST') return importUpload(req, res);
  if ((mm = m(/^\/media\/([0-9a-f]{16})$/))) {
    const t = library.get(mm[1]);
    if (!t) { res.writeHead(404); return res.end(); }
    return U.serveRange(req, res, t.path, U.MIME['.' + t.ext] || 'application/octet-stream');
  }
  // YouTube Music online (sin descargar)
  if ((mm = m(/^\/stream\/([\w-]{11})$/))) {
    if (u.searchParams.get('prefetch')) {   // precargar la URL de la siguiente canción
      try { return U.json(res, 200, await streamer.warm(mm[1])); } catch (e) { return U.json(res, 502, { error: e.message }); }
    }
    return streamer.proxy(req, res, mm[1]);
  }
  if ((mm = m(/^\/ytcover\/([\w-]{11})$/))) {
    const size = THUMB[u.searchParams.get('s')];
    if (!size) return streamer.cover(req, res, mm[1]);
    const src = await streamer.coverFile(mm[1]);
    if (!src) { res.writeHead(404, { 'Cache-Control': 'max-age=300' }); return res.end(); }
    return serveImg(res, await thumbOf(src, 'yt_' + mm[1], size));
  }
  if ((mm = m(/^\/cover\/([0-9a-f]{16})$/))) {
    const f = await library.cover(mm[1]);
    if (!f) { res.writeHead(404, { 'Cache-Control': 'max-age=300' }); return res.end(); }
    const size = THUMB[u.searchParams.get('s')];
    return serveImg(res, size ? await thumbOf(f, mm[1], size) : f);
  }
  if ((mm = m(/^\/api\/track\/([0-9a-f]{16})$/))) {
    const t = library.get(mm[1]);
    return t ? U.json(res, 200, { ...t, plays: stats.plays(t.id) }) : U.json(res, 404, { error: 'no existe' });
  }
  if ((mm = m(/^\/api\/track\/([0-9a-f]{16})\/meta$/)) && M === 'POST') {
    try { return U.json(res, 200, await library.editMeta(mm[1], await body())); }
    catch (e) { return U.json(res, 400, { error: e.message }); }
  }
  // portada: de una imagen que elegiste (base64) o de YouTube Music / YouTube (solo esos servidores)
  if ((mm = m(/^\/api\/track\/([0-9a-f]{16})\/cover$/)) && M === 'POST') {
    const b = await U.readBody(req, 16 * 1024 * 1024);
    if (b.__tooBig) return U.json(res, 413, { error: 'imagen muy grande' });
    try {
      let img = null;
      if (typeof b.data === 'string') img = Buffer.from(b.data.replace(/^data:image\/\w+;base64,/, ''), 'base64');
      else if (typeof b.url === 'string') {
        const uu = new URL(b.url);
        if (uu.protocol !== 'https:' || !/(^|\.)(googleusercontent\.com|ytimg\.com|ggpht\.com)$/.test(uu.hostname)) throw new Error('solo portadas de YouTube Music');
        const r = await fetch(uu, { signal: AbortSignal.timeout(15000) });
        if (!r.ok) throw new Error('no se pudo bajar la portada (' + r.status + ')');
        img = Buffer.from(await r.arrayBuffer());
      }
      return U.json(res, 200, await library.setCover(mm[1], img));
    } catch (e) { return U.json(res, 400, { error: e.message }); }
  }
  if ((mm = m(/^\/api\/track\/([0-9a-f]{16})\/trash$/)) && M === 'POST') {
    try { await library.trash(mm[1]); return U.json(res, 200, { ok: true }); }
    catch (e) { return U.json(res, 400, { error: e.message }); }
  }
  if ((mm = m(/^\/api\/track\/([0-9a-f]{16})\/reveal$/)) && M === 'POST') {
    const t = library.get(mm[1]); if (t) U.openInExplorer(t.path, true);
    return U.json(res, 200, { ok: !!t });
  }
  if ((mm = m(/^\/api\/lyrics\/(yt_[\w-]{11})$/))) {
    const q = u.searchParams, cut = (k) => String(q.get(k) || '').slice(0, 300);
    return U.json(res, 200, await lyrics.get(mm[1], { title: cut('title'), artist: cut('artist'), album: cut('album'), duration: +q.get('duration') || 0, off: q.get('off') === '1' }));
  }
  if ((mm = m(/^\/api\/lyrics\/([0-9a-f]{16})$/))) {
    if (M === 'POST') {
      const buf = await U.readRaw(req, 1e6);
      if (!buf) return U.json(res, 413, { error: 'muy grande' });
      try { return U.json(res, 200, lyrics.saveSidecar(mm[1], buf.toString('utf8'))); } catch (e) { return U.json(res, 400, { error: e.message }); }
    }
    return U.json(res, 200, await lyrics.get(mm[1], { off: u.searchParams.get('off') === '1' }));
  }

  // ---------- radios y podcasts ----------
  if ((mm = m(/^\/cast\/([a-z0-9]{6,24})$/))) return cast.serve(req, res, mm[1]);
  if (p === '/api/cast/reg' && M === 'POST') { const b = await body(); return U.json(res, 200, { ok: cast.reg(b.items) }); }
  if (p === '/api/cast/fetch') {
    try { const txt = await cast.fetchText(u.searchParams.get('u')); res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(txt); }
    catch (e) { return U.json(res, 502, { error: e.message }); }
  }
  if ((mm = m(/^\/api\/cast\/meta\/([a-z0-9]{6,24})$/))) return U.json(res, 200, await cast.meta(mm[1]));
  if (p === '/api/cast/saved') return U.json(res, 200, cast.saved());
  if (p === '/api/cast/save' && M === 'POST') { const b = await body(); return U.json(res, 200, { queued: cast.save([].concat(b.keys || []).map(String)) }); }
  if (p === '/api/cast/remove' && M === 'POST') { const b = await body(); cast.remove([].concat(b.keys || []).map(String), !!b.all); return U.json(res, 200, cast.saved()); }
  if (p === '/api/open' && M === 'POST') {
    const b = await body();
    U.openInExplorer(b.path && S.folders.concat(S.downloadDir, S.videoDir || []).includes(b.path) ? b.path : S.downloadDir);
    return U.json(res, 200, { ok: true });
  }

  // ---------- playlists ----------
  if (p === '/api/playlists' && M === 'GET') return U.json(res, 200, { items: playlists.data.items });
  if (p === '/api/playlists' && M === 'POST') {
    try { return U.json(res, 200, playlistOp(await body())); } catch (e) { return U.json(res, 400, { error: e.message }); }
  }
  if (p === '/api/autoplaylists') return U.json(res, 200, { items: stats.autoPlaylists() });
  if ((mm = m(/^\/api\/similar\/([0-9a-f]{16})$/))) return U.json(res, 200, { ids: stats.similar(mm[1], +u.searchParams.get('n') || 25) });

  // ---------- estadísticas ----------
  // ---------- ¿qué suena? (huella propia, sin clave; AudD opcional) ----------
  if (p === '/api/recognize/sig' && M === 'POST') {
    const b = (await body()) || {};
    try { return U.json(res, 200, await recognizer.bySignature(b.sig, b.samplems)); }
    catch (e) { return U.json(res, e.status || 502, { error: e.message }); }
  }
  if (p === '/api/recognize/config' && M === 'GET') return U.json(res, 200, recognizer.status());
  if (p === '/api/recognize/config' && M === 'POST') {
    try { recognizer.setToken((await body()).token); return U.json(res, 200, recognizer.status()); } catch (e) { return U.json(res, 400, { error: e.message }); }
  }
  if (p === '/api/recognize' && M === 'POST') {
    const buf = await U.readRaw(req, 5 * 1024 * 1024);
    if (!buf || buf.length < 2000) return U.json(res, 400, { error: buf ? 'La grabación salió vacía: revisá el micrófono' : 'Grabación demasiado larga' });
    const mime = String(req.headers['content-type'] || 'audio/webm').split(';')[0];
    if (!/^audio\/|^video\/webm$/.test(mime)) return U.json(res, 400, { error: 'Formato de audio no soportado' });
    try { return U.json(res, 200, await recognizer.recognize(buf, mime)); }
    catch (e) { return U.json(res, e.code === 'NO_TOKEN' ? 412 : 502, { error: e.message, needToken: e.code === 'NO_TOKEN' }); }
  }
  if (p === '/api/recog' && M === 'GET') return U.json(res, 200, { items: recogStore.data.items });
  if (p === '/api/recog' && M === 'POST') {
    const b = (await body()) || {};
    const have = new Map(recogStore.data.items.map((r) => [r.at + '|' + r.title, r]));
    for (const r of (Array.isArray(b.items) ? b.items : []).slice(0, 500).map(cleanRecog).filter(Boolean)) { const k = r.at + '|' + r.title; have.set(k, { ...(have.get(k) || {}), ...r, videoId: r.videoId || (have.get(k) || {}).videoId }); }
    recogStore.data.items = [...have.values()].sort((a, c) => c.at - a.at).slice(0, 1000);
    recogStore.save();
    return U.json(res, 200, { items: recogStore.data.items });
  }
  if (p === '/api/taste' && M === 'GET') return U.json(res, 200, { events: taste.data.events });
  if (p === '/api/taste' && M === 'POST') {
    const b = await body();
    const evs = (Array.isArray(b.events) ? b.events : []).slice(0, 200).map(cleanEvent).filter(Boolean);
    taste.data.events.push(...evs);
    if (taste.data.events.length > 6000) taste.data.events.splice(0, taste.data.events.length - 6000);
    taste.save();
    return U.json(res, 200, { ok: true, n: evs.length });
  }
  if (p === '/api/taste' && M === 'DELETE') {
    // ?only=listens: solo el historial de escuchas (play/skip); sin nada: todo el perfil de gustos
    taste.data.events = u.searchParams.get('only') === 'listens' ? taste.data.events.filter((e) => e.k !== 'play' && e.k !== 'skip') : [];
    taste.save(true); return U.json(res, 200, { ok: true });
  }
  if (p === '/api/stats/play' && M === 'POST') { stats.record(await body()); return U.json(res, 200, { ok: true }); }
  if (p === '/api/stats') return U.json(res, 200, stats.summary(u.searchParams.get('range') || 'month'));

  // ---------- descargas ----------
  if (p === '/api/downloads' && M === 'GET') return U.json(res, 200, downloads.list());
  if (p === '/api/downloads' && M === 'POST') {
    if (!YTDLP) return U.json(res, 500, { error: 'yt-dlp no encontrado. Ejecutá instalar.bat' });
    const b = await body();
    const urls = [].concat(b.urls || b.url || []).map((x) => String(x).trim()).filter((x) => /^https?:\/\//i.test(x));
    if (!urls.length) return U.json(res, 400, { error: 'URL inválida' });
    const format = ['mp3', 'm4a', 'opus', 'mp4'].includes(b.format) ? b.format : 'mp3';
    if (!FFMPEG) return U.json(res, 500, { error: 'ffmpeg no encontrado (necesario para convertir)' });
    if (b.cookies === 'txt' && !fs.existsSync(COOKIES_TXT)) return U.json(res, 400, { error: 'Elegiste cookies .txt pero no hay ninguno cargado (botón 🍪).' });
    const ids = urls.slice(0, 200).map((url) => downloads.add({ url, format, quality: String(b.quality || ''), playlist: !!b.playlist, cookies: String(b.cookies || ''), dest: b.dest || (format === 'mp4' && S.videoToDownloads && S.videoDir ? S.videoDir : S.downloadDir) }).id);
    return U.json(res, 200, { ids });
  }
  if ((mm = m(/^\/api\/downloads\/(\d+)\/cancel$/)) && M === 'POST') {
    const j = downloads.jobs.get(mm[1]);
    if (j && j.sync) sync.stop();
    return U.json(res, 200, { ok: downloads.cancel(mm[1]) });
  }
  if ((mm = m(/^\/api\/downloads\/(\d+)\/retry$/)) && M === 'POST') {
    const j = downloads.retry(mm[1]);
    return j ? U.json(res, 200, { id: j.id }) : U.json(res, 404, { error: 'no existe' });
  }
  if ((mm = m(/^\/api\/downloads\/(\d+)\/log$/))) {
    const j = downloads.jobs.get(mm[1]);
    return U.json(res, 200, { log: j ? j.log : [] });
  }
  if (p === '/api/downloads/history' && M === 'DELETE') { downloads.removeHistory(u.searchParams.get('id')); return U.json(res, 200, downloads.list()); }

  // ---------- YouTube Music (ytmusicapi) ----------
  if (p.startsWith('/api/ytm/')) {
    const q = u.searchParams;
    try {
      if (p === '/api/ytm/status') return U.json(res, 200, ytm.available() ? await ytm.call('status', {}, { timeout: 30000 }) : { auth: false, unavailable: true, error: 'ytmusicapi no está instalado' });
      if (p === '/api/ytm/search' && !String(q.get('q') || '').trim()) return U.json(res, 200, { items: [] });   // búsqueda vacía: no molestar a YouTube
      if (p === '/api/ytm/search') {
        const filter = ['songs', 'videos', 'albums', 'playlists'].includes(q.get('filter')) ? q.get('filter') : 'songs';
        return U.json(res, 200, { items: annotate(await ytm.call('search', { q: String(q.get('q') || '').slice(0, 200), filter, limit: 30 }, { cacheMs: 10 * 60e3 })) });
      }
      if (p === '/api/ytm/liked') return U.json(res, 200, annotateList(await ytm.call('liked', { limit: +q.get('limit') || 1000 }, { timeout: 120000, cacheMs: 60e3 })));
      if (p === '/api/ytm/playlists') return U.json(res, 200, { items: await ytm.call('playlists', {}, { cacheMs: 60e3 }) });
      if (p === '/api/ytm/history') return U.json(res, 200, { items: annotate(await ytm.call('history', {}, { cacheMs: 30e3 })) });
      if ((mm = m(/^\/api\/ytm\/playlist\/([\w-]+)$/))) return U.json(res, 200, annotateList(await ytm.call('playlist', { id: mm[1], limit: 1000 }, { timeout: 120000, cacheMs: 60e3 })));
      if ((mm = m(/^\/api\/ytm\/album\/([\w-]+)$/))) return U.json(res, 200, annotateList(await ytm.call('album', { browseId: mm[1] }, { cacheMs: 30 * 60e3 })));
      // Explorar: rankings del país, géneros y estados de ánimo (sin cuenta)
      if (p === '/api/ytm/explore') {
        const country = /^[A-Za-z]{2}$/.test(q.get('country') || '') ? q.get('country').toUpperCase() : 'ZZ';
        return U.json(res, 200, await ytm.call('explore', { country }, { timeout: 60000, cacheMs: 6 * 3600e3 }));
      }
      if (p === '/api/ytm/mood') {
        const params = String(q.get('params') || '');
        if (!/^[\w%=-]{4,200}$/.test(params)) return U.json(res, 400, { error: 'categoría inválida' });
        const country = /^[A-Za-z]{2}$/.test(q.get('country') || '') ? q.get('country').toUpperCase() : 'ZZ';
        return U.json(res, 200, await ytm.call('mood', { params, country }, { timeout: 60000, cacheMs: 6 * 3600e3 }));
      }
      if (p === '/api/ytm/songs') {
        const ids = [...new Set(String(q.get('ids') || '').split(',').filter((x) => /^[\w-]{11}$/.test(x)))].slice(0, 200);   // sin repetidas
        return U.json(res, 200, annotateList(await ytm.call('songs', { ids }, { timeout: 120000, cacheMs: 60 * 60e3 })));
      }
      if ((mm = m(/^\/api\/ytm\/radio\/([\w-]{11})$/))) return U.json(res, 200, annotateList(await ytm.call('radio', { videoId: mm[1], limit: 50 }, { cacheMs: 10 * 60e3 })));
      if (p === '/api/ytm/rate' && M === 'POST') {
        const b = await body();
        if (!/^[\w-]{11}$/.test(b.videoId || '')) return U.json(res, 400, { error: 'videoId inválido' });
        const r = await ytm.call('rate', { videoId: b.videoId, rating: b.rating === 'INDIFFERENT' ? 'INDIFFERENT' : 'LIKE' });
        ytm.clearCache();
        return U.json(res, 200, r);
      }
    } catch (e) { return ytmErr(res, e); }
    return U.json(res, 404, { error: 'no existe' });
  }

  // ---------- cuenta de Petalwave con Google (playlists y ♥ en tu Google Drive) ----------
  if (p === '/gauth') {
    let ok = true, msg = '';
    try { const s = await gdrive.callback(u.searchParams); msg = 'sesión iniciada' + (s.email ? ' como <b>' + s.email.replace(/[<>&"]/g, '') + '</b>' : '') + '. Tus playlists y ♥ se van a juntar en todos tus Petalwave.'; broadcast('gsync', s); }
    catch (e) { ok = false; msg = String(e.message).replace(/[<>&]/g, ''); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(callbackPage(ok, msg, 'Google', '#8ab4f8'));
  }
  if (p.startsWith('/api/gsync')) {
    try {
      if (p === '/api/gsync' && M === 'GET') return U.json(res, 200, gdrive.status());
      if (p === '/api/gsync/login' && M === 'POST') return U.json(res, 200, { url: gdrive.loginUrl() });
      if (p === '/api/gsync/logout' && M === 'POST') return U.json(res, 200, gdrive.logout());
      if (p === '/api/gsync/doc' && M === 'GET') return U.json(res, 200, await gdrive.read());
      // qué playlist de este equipo es cuál en tu Drive (lo usa ui/js/gsync.js)
      if (p === '/api/gsync/state' && M === 'GET') return U.json(res, 200, gdrive.store.data.state || {});
      if (p === '/api/gsync/state' && M === 'POST') { const b = await U.readBody(req, 8e6); if (!b || b.__tooBig || !gdrive.store.data.refresh) return U.json(res, 400, { error: 'no se pudo guardar' }); gdrive.store.data.state = b; gdrive.store.save(); return U.json(res, 200, { ok: true }); }
      if (p === '/api/gsync/doc' && M === 'POST') { const b = (await U.readBody(req, 8e6)) || {}; if (b.__tooBig) return U.json(res, 413, { error: 'demasiados datos' }); return U.json(res, 200, await gdrive.write(b.doc, b.version)); }
    } catch (e) { return U.json(res, e.status || 400, { error: e.message }); }
    return U.json(res, 404, { error: 'no existe' });
  }
  // ---------- Spotify (sesión oficial; el audio sale de YouTube Music, nunca de Spotify) ----------
  if (p === '/spotify/callback') {
    let ok = true, msg = '';
    const escH = (x) => String(x).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
    try { await spotify.callback(u.searchParams); const s = spotify.status(); msg = `sesión iniciada${s.user ? ' como <b>' + escH(s.user.name) + '</b>' : ''}.`; }
    catch (e) { ok = false; msg = String(e.message).replace(/[<>&]/g, ''); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(callbackPage(ok, msg));
  }
  // TikTok: la canción de cada video (la lista de videos la lee la interfaz de tu exportación de datos)
  if (p === '/api/tiktok/music' && M === 'POST') {
    const b = await body();
    return U.json(res, 200, { items: await tiktok.music(b.ids) });
  }
  if ((mm = m(/^\/api\/tiktok\/sound\/(\d{8,25})$/))) {
    try {
      const r = await tiktok.sound(mm[1]);
      res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': r.buf.length, 'Cache-Control': 'no-store', 'X-Music-Id': encodeURIComponent(r.musicId) });
      return res.end(r.buf);
    } catch (e) { return U.json(res, 502, { error: e.message }); }
  }
  if (p.startsWith('/api/spotify/')) {
    try {
      if (p === '/api/spotify/status') return U.json(res, 200, spotify.status());
      if (p === '/api/spotify/config' && M === 'POST') { spotify.setClientId((await body()).clientId); return U.json(res, 200, spotify.status()); }
      if (p === '/api/spotify/login') return U.json(res, 200, { url: spotify.loginUrl() });
      if (p === '/api/spotify/logout' && M === 'POST') { spotify.logout(); return U.json(res, 200, spotify.status()); }
      if (p === '/api/spotify/playlists') return U.json(res, 200, { items: await spotify.playlists() });
      if (p === '/api/spotify/list') return U.json(res, 200, await spotify.list(u.searchParams.get('kind'), u.searchParams.get('id')));
      if (p === '/api/spotify/url' && M === 'POST') return U.json(res, 200, await spotify.fromUrl((await body()).url));
      if (p === '/api/spotify/match' && M === 'POST') {
        const b = await body();
        // copias: la marca "local" no se guarda en la caché de coincidencias
        const found = (await spotify.match(b.tracks)).map((m) => (m ? { ...m } : null));
        annotate(found.filter(Boolean));
        return U.json(res, 200, { matches: found });
      }
    } catch (e) { return U.json(res, e.auth ? 401 : 502, { error: e.message, auth: !!e.auth }); }
    return U.json(res, 404, { error: 'no existe' });
  }

  // ---------- sincronización / YouTube Music ----------
  if (p === '/api/sync' && M === 'GET') return U.json(res, 200, sync.view({ cookieExpired }));
  if (p === '/api/sync' && M === 'POST') {
    try { sync.update(await body()); return U.json(res, 200, sync.view({ cookieExpired })); } catch (e) { return U.json(res, 400, { error: e.message }); }
  }
  if (p === '/api/sync/run' && M === 'POST') {
    const b = await body();
    if (!fs.existsSync(COOKIES_TXT)) return U.json(res, 400, { error: 'Para sincronizar con tu cuenta necesitás cargar cookies.txt (botón 🍪).' });
    if (sync.state.running) return U.json(res, 409, { error: 'Ya hay una sincronización en curso.' });
    sync.run(b.id);
    return U.json(res, 200, { state: sync.state });
  }
  if (p === '/api/sync/stop' && M === 'POST') { sync.stop(); return U.json(res, 200, { state: sync.state }); }
  if (p === '/api/sync/discover') return U.json(res, 200, await sync.discover());
  if (p === '/api/yt/inspect' && M === 'POST') { const b = await body(); return U.json(res, 200, await sync.inspect(String(b.url || ''))); }

  // ---------- cookies.txt ----------
  if (p === '/api/cookies' && M === 'POST') {
    const buf = await U.readRaw(req, 5e6);
    if (!buf) return U.json(res, 413, { error: 'Archivo muy grande' });
    const txt = buf.toString('utf8');
    // las líneas "#HttpOnly_" son cookies de verdad (las de sesión), no comentarios
    const valid = txt.split(/\r?\n/).map((l) => l.replace(/^#HttpOnly_/, '')).filter((l) => l && !l.startsWith('#') && l.split('\t').length >= 7);
    if (!valid.length) return U.json(res, 400, { error: 'No parece un cookies.txt (formato Netscape). Exportalo con una extensión tipo "Get cookies.txt LOCALLY".' });
    if (!valid.some((l) => /youtube\.com/i.test(l.split('\t')[0]))) return U.json(res, 400, { error: 'El archivo no tiene cookies de youtube.com. Exportalo estando en youtube.com con la sesión iniciada.' });
    fs.writeFileSync(COOKIES_TXT, txt.startsWith('# Netscape') ? txt : '# Netscape HTTP Cookie File\n' + txt);
    U.privatize(COOKIES_TXT);   // solo tu usuario de Windows puede leer tu sesión
    cookieExpired = false;
    broadcast('cookies', { has: true, expired: false });
    return U.json(res, 200, { ok: true, count: valid.length });
  }
  if (p === '/api/cookies' && M === 'DELETE') {
    if (fs.existsSync(COOKIES_TXT)) fs.unlinkSync(COOKIES_TXT);
    broadcast('cookies', { has: false, expired: false });
    return U.json(res, 200, { ok: true });
  }

  // ---------- wallpaper ----------
  if (p === '/wallpaper') {
    const wp = findWallpaper();
    if (!wp) { res.writeHead(404); return res.end(); }
    const ext = path.extname(wp).slice(1);
    if (WP_VIDEO.has(ext)) return U.serveRange(req, res, wp, ext === 'webm' ? 'video/webm' : 'video/mp4');
    res.writeHead(200, { 'Content-Type': U.MIME[path.extname(wp)] || 'image/jpeg', 'Cache-Control': 'no-cache' });
    return fs.createReadStream(wp).pipe(res);
  }
  if (p === '/api/wallpaper' && M === 'GET') {
    const wp = findWallpaper();
    const ext = wp ? path.extname(wp).slice(1) : null;
    return U.json(res, 200, { has: !!wp, ext, kind: !wp ? null : WP_VIDEO.has(ext) ? 'video' : ext === 'gif' ? 'gif' : 'image', size: wp ? fs.statSync(wp).size : 0 });
  }
  if (p === '/api/wallpaper' && M === 'POST') {
    const ext = WP_EXT[(req.headers['content-type'] || '').split(';')[0]];
    if (!ext) return U.json(res, 400, { error: 'Formato no soportado (jpg, png, webp, gif, mp4, webm)' });
    const max = WP_VIDEO.has(ext) ? 300e6 : 30e6;
    const buf = await U.readRaw(req, max);
    if (!buf) return U.json(res, 413, { error: `Archivo muy grande (máx ${max / 1e6} MB)` });
    for (const e of Object.values(WP_EXT)) { const f = path.join(HOME, 'wallpaper.' + e); if (fs.existsSync(f)) fs.unlinkSync(f); }
    fs.writeFileSync(path.join(HOME, 'wallpaper.' + ext), buf);
    return U.json(res, 200, { ok: true });
  }
  if (p === '/api/wallpaper' && M === 'DELETE') { const wp = findWallpaper(); if (wp) fs.unlinkSync(wp); return U.json(res, 200, { ok: true }); }

  res.writeHead(404); res.end('404');
}

// ---------- seguridad del servidor local ----------
// Solo responde a la ventana de petalwave (o a tu navegador abierto en esta misma dirección).
// - Host: frena el "DNS rebinding" (una página que se hace pasar por 127.0.0.1 con su propio dominio).
// - Sec-Fetch-Site / Origin: frena que otra página web abierta en tu navegador mande pedidos al servidor
//   (cambiar ajustes, empezar descargas, actualizar…).
const OK_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`, `[::1]:${PORT}`]);
const OK_ORIGINS = new Set([...OK_HOSTS].map((h) => 'http://' + h));
function allowed(req) {
  if (!OK_HOSTS.has(String(req.headers.host || '').toLowerCase())) return 'host';
  // la vuelta del inicio de sesión de Spotify llega desde accounts.spotify.com; la protegen el "state" y PKCE
  if (req.method === 'GET' && /^\/spotify\/callback(\?|$)/.test(req.url || '')) return null;
  if (req.method === 'GET' && /^\/gauth(\?|$)/.test(req.url || '')) return null;   // vuelta de Google (también con state y PKCE)
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') return 'sitio';
  const origin = req.headers.origin;
  if (origin && !OK_ORIGINS.has(origin.toLowerCase())) return 'origen';
  return null;
}

// encabezados de seguridad en todas las respuestas:
// - CSP: la interfaz solo carga código propio (nada de scripts de otros sitios) y no se puede meter dentro de otra página
// - nosniff / DENY / no-referrer: el navegador no adivina tipos, no se puede enmarcar y no se filtra la dirección local
const SEC_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob: data:; font-src 'self' data:; connect-src 'self' https://ws.audioscrobbler.com https://ntfy.sh https://api.mymemory.translated.net https://api.open-meteo.com https://geocoding-api.open-meteo.com https://es.wikipedia.org https://en.wikipedia.org https://pt.wikipedia.org; worker-src 'self' blob:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

const server = http.createServer((req, res) => {
  for (const [k, v] of Object.entries(SEC_HEADERS)) res.setHeader(k, v);
  const why = allowed(req);
  if (why) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('petalwave: pedido rechazado (' + why + ')');
  }
  route(req, res).catch((e) => {
    console.error('error en', req.url, e);
    U.json(res, 500, { error: e.message });
  });
});

server.listen(PORT, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${PORT}`;
  console.log(`\n  petalwave 2.0 en ${url}`);
  console.log(`  yt-dlp : ${YTDLP || 'NO ENCONTRADO'}`);
  console.log(`  ffmpeg : ${FFMPEG || 'NO ENCONTRADO'}  ffprobe: ${FFPROBE || 'NO ENCONTRADO'}`);
  console.log(`  carpetas: ${S.folders.join(' | ')}\n`);
  // la sesión de YouTube (cookies.txt) y la de Spotify (data\spotify.json): solo tu usuario de Windows
  U.privatize(DATA, true, path.join(DATA, 'settings.json'));
  U.privatize(COOKIES_TXT);
  library.scan();
  library.watch();
  if (!process.argv.includes('--no-open')) {
    const a = U.IS_WIN ? ['/c', 'start', '', url] : [url];
    spawn(U.IS_WIN ? 'cmd' : 'xdg-open', a, { detached: true, stdio: 'ignore' }).unref();
  }
});

const shutdown = () => { downloads.stopAll(); ytm.stop(); playlists.save(true); taste.save(true); settings.save(true); stats.store.save(true); library.store.save(true); process.exit(0); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
