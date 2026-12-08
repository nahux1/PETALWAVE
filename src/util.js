// utilidades compartidas del servidor (sin dependencias externas)
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execSync } = require('child_process');

const IS_WIN = process.platform === 'win32';

// ---------- localizar binarios (yt-dlp, ffmpeg, ffprobe) ----------
function findBin(name, root, home) {
  const exe = IS_WIN ? name + '.exe' : name;
  const candidates = [
    ...(home && home !== root ? [path.join(home, 'bin', exe)] : []),   // Linux: copia propia que se puede actualizar
    path.join(root, 'bin', exe),
    path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links', exe),
  ];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  try {
    const p = execSync(IS_WIN ? `where ${name}` : `which ${name}`, { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString().split(/\r?\n/)[0].trim();
    if (p) return p;
  } catch {}
  // winget instala ffmpeg dentro de Packages\Gyan.FFmpeg_*\ffmpeg-*\bin
  try {
    const pk = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
    for (const d of fs.readdirSync(pk)) {
      if (!d.toLowerCase().includes(name.replace('probe', 'mpeg'))) continue;
      for (const sub of fs.readdirSync(path.join(pk, d))) {
        const f = path.join(pk, d, sub, 'bin', exe);
        if (fs.existsSync(f)) return f;
      }
    }
  } catch {}
  return null;
}

// Linux: carpetas del usuario (Música, Descargas) según xdg-user-dir, que respeta el idioma del sistema
function xdgDir(kind, fallback) {
  if (IS_WIN) return null;
  try {
    const p = require('child_process').execFileSync('xdg-user-dir', [kind], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (p && p !== require('os').homedir() && fs.existsSync(p)) return p;
  } catch {}
  for (const n of [fallback, kind === 'MUSIC' ? 'Music' : 'Downloads']) { const d = path.join(require('os').homedir(), n); if (fs.existsSync(d)) return d; }
  return null;
}
// Linux: el yt-dlp que viene con la app (solo lectura dentro del AppImage) se copia a HOME/bin la primera vez,
// así el actualizador de yt-dlp puede reemplazarlo sin tocar la app
// (ffmpeg y ffprobe también: un paquete armado desde Windows no conserva el permiso de ejecución)
function prepareHomeBin(root, home) {
  if (IS_WIN) return;
  for (const name of ['yt-dlp', 'ffmpeg', 'ffprobe']) {
    const src = path.join(root, 'bin', name), dst = path.join(home, 'bin', name);
    try {
      if (!fs.existsSync(src)) continue;
      if (name !== 'yt-dlp') { try { fs.accessSync(src, fs.constants.X_OK); continue; } catch {} }   // ya se puede ejecutar: no hace falta copia
      // yt-dlp: solo la primera vez (después se actualiza solo); ffmpeg: cuando cambia el que trae la app
      if (fs.existsSync(dst) && (name === 'yt-dlp' || fs.statSync(dst).size === fs.statSync(src).size)) continue;
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst + '.tmp'); fs.chmodSync(dst + '.tmp', 0o755); fs.renameSync(dst + '.tmp', dst);
    } catch (e) { console.error('no pude preparar', name, 'en', dst, e.message); }
  }
}

// yt-dlp necesita un motor de JavaScript para YouTube: se le pasa el mismo Node que corre petalwave
// (en la versión portable no hay deno ni Node instalado en el sistema)
const YT_JS = ['--js-runtimes', 'node:' + process.execPath];

const sha = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);

// ---------- HTTP ----------
function json(res, code, obj) {
  if (res.headersSent) return;
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
// cuerpo JSON con límite de tamaño (evita que un pedido gigante llene la memoria)
function readBody(req, limit = 2e6) {
  return new Promise((ok) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size <= limit) chunks.push(c); });
    req.on('end', () => {
      if (size > limit) return ok({ __tooBig: true });
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        ok(v && typeof v === 'object' && !Array.isArray(v) ? v : {});   // solo objetos: null, listas o textos no sirven
      } catch { ok({}); }
    });
    req.on('error', () => ok({}));
  });
}
// cuerpo binario con límite: devuelve null si se pasa
function readRaw(req, limit) {
  return new Promise((ok) => {
    const chunks = []; let size = 0, over = false;
    req.on('data', (c) => { size += c.length; if (size > limit) over = true; else chunks.push(c); });
    req.on('end', () => ok(over ? null : Buffer.concat(chunks)));
    req.on('error', () => ok(null));
  });
}

// ---------- limitador de concurrencia (p. ej. no más de 2 ffmpeg a la vez) ----------
class Limiter {
  constructor(n) { this.n = n; this.active = 0; this.q = []; }
  run(fn) {
    return new Promise((ok, err) => { this.q.push({ fn, ok, err }); this._next(); });
  }
  _next() {
    while (this.active < this.n && this.q.length) {
      const { fn, ok, err } = this.q.shift();
      this.active++;
      Promise.resolve().then(fn).then(ok, err).finally(() => { this.active--; this._next(); });
    }
  }
}

// ejecuta un binario y junta la salida (con timeout para que nada quede colgado)
function run(bin, args, { timeout = 60000, env } = {}) {
  return new Promise((ok) => {
    let out = [], err = [];
    let p;
    try { p = spawn(bin, args, { windowsHide: true, env: env || { ...process.env, PYTHONIOENCODING: 'utf-8' } }); }
    catch (e) { return ok({ code: -1, out: '', err: String(e) }); }
    const t = setTimeout(() => { try { p.kill(); } catch {} }, timeout);
    p.stdout.on('data', (c) => out.push(c));
    p.stderr.on('data', (c) => err.push(c));
    p.on('error', (e) => { clearTimeout(t); ok({ code: -1, out: '', err: String(e) }); });
    p.on('close', (code) => {
      clearTimeout(t);
      ok({ code, out: Buffer.concat(out).toString('utf8'), err: Buffer.concat(err).toString('utf8') });
    });
  });
}

// mata un proceso y sus hijos (yt-dlp → ffmpeg)
function killTree(proc) {
  if (!proc || proc.exitCode !== null) return;
  if (IS_WIN) spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true });
  else {
    // primero los hijos (ffmpeg que lanzó yt-dlp), después el proceso
    try { require('child_process').spawnSync('pkill', ['-TERM', '-P', String(proc.pid)], { timeout: 3000 }); } catch {}
    try { proc.kill('SIGTERM'); } catch {}
  }
}

// ---------- texto ----------
// normaliza para comparar títulos: sin acentos, sin "(Official Video)", sin signos
function normalize(s) {
  return String(s || '').toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\((official|lyric|lyrics|audio|video|visualizer|music video|hd|hq|4k)[^)]*\)|\[(official|lyric|lyrics|audio|video|visualizer|hd|hq|4k)[^\]]*\]/g, '')
    .replace(/\b(official (music )?video|lyrics?|audio oficial|video oficial)\b/g, '')
    .replace(/[^a-z0-9぀-ヿ一-鿿가-힯]+/g, ' ')
    .trim();
}

// ---------- formatos ----------
const AUDIO_EXT = new Set(['.mp3', '.flac', '.wav', '.ogg', '.oga', '.opus', '.m4a', '.aac', '.weba']);
const VIDEO_EXT = new Set(['.mp4', '.webm', '.m4v']);
const MIME = {
  '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.oga': 'audio/ogg',
  '.opus': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.weba': 'audio/webm',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.m4v': 'video/mp4',
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

// archivos con tu sesión (cookies.txt, data\spotify.json…): en Windows, que solo tu usuario (y el sistema) puedan leerlos,
// aunque la carpeta de petalwave esté en un lugar compartido con otras cuentas de la PC
// Pasos seguros: 1) dar permiso explícito a tu usuario y al sistema, 2) recién ahí cortar los permisos heredados.
// En una carpeta se aplica solo a la carpeta (sin /T): Windows se lo hereda a los archivos de adentro.
// Al final se comprueba que petalwave siga pudiendo leer y escribir; si no, se restablecen los permisos normales.
function privatize(target, dir = false, probe = null) {
  if (!IS_WIN) { try { if (fs.existsSync(target)) fs.chmodSync(target, dir ? 0o700 : 0o600); } catch {} return; }   // Linux: solo tu usuario
  if (!process.env.USERNAME || !fs.existsSync(target)) return;
  const { spawnSync } = require('child_process');
  const icacls = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'icacls.exe');
  const who = (process.env.USERDOMAIN ? process.env.USERDOMAIN + '\\' : '') + process.env.USERNAME;
  const inh = dir ? '(OI)(CI)' : '';
  const run = (args) => { try { return spawnSync(icacls, [target, ...args, '/Q'], { windowsHide: true, timeout: 15000 }).status === 0; } catch { return false; } };
  if (!run(['/grant:r', `${who}:${inh}F`, '/grant:r', `*S-1-5-18:${inh}F`])) return;   // si no se pudo dar el permiso, no se toca nada más
  run(['/inheritance:r']);
  try {
    const f = probe || target;
    fs.accessSync(f, fs.constants.R_OK | fs.constants.W_OK);
    if (dir) { const t = path.join(target, '.pw-permisos'); fs.writeFileSync(t, 'ok'); fs.readFileSync(t); fs.unlinkSync(t); }
  } catch {
    spawnSync(icacls, [target, '/reset', ...(dir ? ['/T'] : []), '/C', '/Q'], { windowsHide: true, timeout: 30000 });   // volver a como estaba
  }
}

// sirve un archivo con soporte de Range correcto (incluye "bytes=-N" y rangos inválidos → 416)
function serveRange(req, res, file, type) {
  let st;
  try { st = fs.statSync(file); } catch { res.writeHead(404); return res.end(); }
  const size = st.size;
  const range = req.headers.range;
  const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
  if (!range) {
    res.writeHead(200, { ...base, 'Content-Length': size });
    return fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  }
  const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  let start, end;
  if (m && m[1] === '' && m[2] !== '') { start = Math.max(0, size - +m[2]); end = size - 1; }  // sufijo: últimos N bytes
  else if (m) { start = m[1] ? +m[1] : 0; end = m[2] ? Math.min(+m[2], size - 1) : size - 1; }
  if (!m || start > end || start >= size) {
    res.writeHead(416, { 'Content-Range': `bytes */${size}` });
    return res.end();
  }
  res.writeHead(206, { ...base, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
  fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
}

// guardado JSON atómico y con "debounce" (no escribe al disco en cada cambio)
class JsonStore {
  constructor(file, def) {
    this.file = file;
    let raw = null;
    try { raw = fs.readFileSync(file, 'utf8'); } catch {}
    try { this.data = raw == null ? def() : JSON.parse(raw.replace(/^﻿/, '')); }
    catch (e) {
      // dañado: se aparta una copia antes de empezar de cero, así el próximo guardado no lo pisa
      const bad = file + '.danado-' + new Date().toISOString().replace(/[:.]/g, '-');
      try { fs.copyFileSync(file, bad); console.error('archivo dañado, guardé una copia en', bad, '-', e.message); } catch {}
      this.data = def();
    }
    this.t = null;
  }
  save(now = false) {
    clearTimeout(this.t);
    const write = () => {
      try {
        const tmp = this.file + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(this.data));
        fs.renameSync(tmp, this.file);
      } catch (e) { console.error('no pude guardar', this.file, e.message); }
    };
    if (now) write(); else this.t = setTimeout(write, 700);
  }
}

function openInExplorer(target, select) {
  try {
    if (IS_WIN) spawn('explorer', select ? ['/select,', target] : [target], { detached: true, stdio: 'ignore' }).unref();
    else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [select ? path.dirname(target) : target], { detached: true, stdio: 'ignore' }).unref();
  } catch {}
}

module.exports = {
  IS_WIN, findBin, xdgDir, prepareHomeBin, sha, json, readBody, readRaw, Limiter, run, killTree, normalize,
  AUDIO_EXT, VIDEO_EXT, MIME, serveRange, privatize, YT_JS, JsonStore, openInExplorer,
};
