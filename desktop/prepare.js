// arma release/linux-app: la app de Petalwave para meter dentro del paquete de Linux (AppImage / tar.gz)
// - el código (server.js, src, ui, lib/py sin lo que es solo de Windows)
// - yt-dlp para Linux y ffmpeg/ffprobe estáticos para Linux, bajados de GitHub y verificados con SHA-256
// Sin datos personales: nada de data/, descargas/, cookies ni wallpaper.
'use strict';
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const SRC = path.resolve(__dirname, '..');
const OUT = path.join(SRC, 'release', 'linux-app');
const CACHE = path.join(SRC, 'release', 'cache-linux');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'bin'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'licencias'), { recursive: true });
fs.mkdirSync(CACHE, { recursive: true });

const skip = (p) => /(^|[\\/])__pycache__([\\/]|$)/.test(p) || /\.pyd$|\.exe$|\.dll$/i.test(p) || /[\\/]lib[\\/]py[\\/]bin([\\/]|$)/.test(p);
function copy(rel) {
  const from = path.join(SRC, rel), to = path.join(OUT, rel);
  if (!fs.existsSync(from)) return;
  fs.cpSync(from, to, { recursive: true, filter: (p) => !skip(p) });
}
for (const f of ['server.js', 'index.html', 'version.json', 'README.md', 'CHANGELOG.md', 'LICENSE', 'ui', 'src', 'lib/py']) copy(f);
fs.mkdirSync(path.join(OUT, 'build'), { recursive: true });
fs.copyFileSync(path.join(SRC, 'build', 'icon.png'), path.join(OUT, 'build', 'icon.png'));
fs.mkdirSync(path.join(__dirname, 'res'), { recursive: true });
fs.copyFileSync(path.join(SRC, 'build', 'icon.png'), path.join(__dirname, 'res', 'icon.png'));

// versión del paquete = versión de Petalwave
const ver = JSON.parse(fs.readFileSync(path.join(SRC, 'version.json'), 'utf8').replace(/^﻿/, '')).version;
const pkgFile = path.join(__dirname, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
if (pkg.version !== ver) { pkg.version = ver; fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n'); }

function get(url, { json = false, file = null } = {}, hops = 0) {
  return new Promise((ok, bad) => {
    const headers = { 'User-Agent': 'petalwave-build', Accept: json ? 'application/vnd.github+json' : '*/*' };
    // la API de GitHub limita los pedidos sin sesión: si hay GITHUB_TOKEN (gh auth token) se usa, solo con api.github.com
    if (process.env.GITHUB_TOKEN && new URL(url).hostname === 'api.github.com') headers.Authorization = 'Bearer ' + process.env.GITHUB_TOKEN;
    const req = https.get(url, { headers }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && hops < 6) { res.resume(); return ok(get(new URL(res.headers.location, url).href, { json, file }, hops + 1)); }
      if (res.statusCode !== 200) { res.resume(); return bad(new Error(url + ' → HTTP ' + res.statusCode)); }
      if (file) { const w = fs.createWriteStream(file); res.pipe(w); w.on('finish', () => w.close(() => ok(file))); w.on('error', bad); return; }
      const ch = []; res.on('data', (c) => ch.push(c)); res.on('end', () => { const b = Buffer.concat(ch).toString('utf8'); try { ok(json ? JSON.parse(b) : b); } catch (e) { bad(e); } });
    });
    req.on('error', bad);
  });
}
// última versión de un repo sin usar la API (que sin sesión tiene un límite de 60 pedidos por hora):
// github.com/<repo>/releases/latest redirige a .../releases/tag/<versión>
// (si el repo se mudó, GitHub redirige primero al nombre nuevo: se sigue)
function latestTag(repo, url = `https://github.com/${repo}/releases/latest`, hops = 0) {
  return new Promise((ok, bad) => {
    https.get(url, { headers: { 'User-Agent': 'petalwave-build' } }, (res) => {
      res.resume();
      const loc = res.headers.location ? new URL(res.headers.location, url).href : '';
      const m = /\/releases\/tag\/([^/?#]+)/.exec(loc);
      if (m) return ok(decodeURIComponent(m[1]));
      if ([301, 302, 307, 308].includes(res.statusCode) && loc && hops < 5) return ok(latestTag(repo, loc, hops + 1));
      bad(new Error('no pude ver la última versión de ' + repo + ' (HTTP ' + res.statusCode + ')'));
    }).on('error', bad);
  });
}
const sha256 = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const sumFor = (text, name) => { const l = text.split(/\r?\n/).map((x) => x.trim().split(/\s+/)).find((p) => p[1] && p[1].replace(/^\*/, '').replace(/^\.\//, '') === name); return l ? l[0].toLowerCase() : null; };

(async () => {
  // yt-dlp (programa único para Linux, trae su propio Python)
  const yt = { tag_name: await latestTag('yt-dlp/yt-dlp') };
  const ytBase = `https://github.com/yt-dlp/yt-dlp/releases/download/${yt.tag_name}/`;
  const ytSum = sumFor(await get(ytBase + 'SHA2-256SUMS'), 'yt-dlp_linux');
  const ytFile = path.join(CACHE, 'yt-dlp_linux-' + yt.tag_name);
  if (!fs.existsSync(ytFile) || sha256(ytFile) !== ytSum) await get(ytBase + 'yt-dlp_linux', { file: ytFile });
  if (sha256(ytFile) !== ytSum) throw new Error('yt-dlp_linux no coincide con su SHA-256');
  fs.copyFileSync(ytFile, path.join(OUT, 'bin', 'yt-dlp'));
  fs.writeFileSync(path.join(OUT, 'licencias', 'yt-dlp-LICENSE.txt'), 'yt-dlp: The Unlicense (public domain) - https://github.com/yt-dlp/yt-dlp\n');
  console.log('yt-dlp', yt.tag_name);

  // ffmpeg + ffprobe estáticos (builds de BtbN, la versión estable más nueva, GPL)
  // la lista de archivos sale del propio checksums.sha256 de la versión (sin API)
  const ff = { tag_name: await latestTag('BtbN/FFmpeg-Builds') };
  const ffSums = await get(`https://github.com/BtbN/FFmpeg-Builds/releases/download/${ff.tag_name}/checksums.sha256`);
  const asset = ffSums.split(/\r?\n/).map((l) => (l.trim().split(/\s+/)[1] || '').replace(/^\*/, '').replace(/^\.\//, '')).filter((n) => /^ffmpeg-n\d+(\.\d+)*-latest-linux64-gpl-\d+\.\d+\.tar\.xz$/.test(n)).sort().pop();
  if (!asset) throw new Error('no encontré ffmpeg para linux64 en BtbN');
  const ffBase = `https://github.com/BtbN/FFmpeg-Builds/releases/download/${ff.tag_name}/`;
  const ffSum = sumFor(ffSums, asset);
  const ffFile = path.join(CACHE, asset);
  if (!fs.existsSync(ffFile) || sha256(ffFile) !== ffSum) await get(ffBase + asset, { file: ffFile });
  if (!ffSum || sha256(ffFile) !== ffSum) throw new Error('ffmpeg no coincide con su SHA-256');
  const ex = path.join(CACHE, 'ff-x');
  fs.rmSync(ex, { recursive: true, force: true }); fs.mkdirSync(ex);
  const t = spawnSync('tar', ['-xf', ffFile, '-C', ex]);
  if (t.status !== 0) throw new Error('no pude abrir ' + asset + ': ' + t.stderr);
  const dir = path.join(ex, fs.readdirSync(ex)[0]);
  for (const b of ['ffmpeg', 'ffprobe']) fs.copyFileSync(path.join(dir, 'bin', b), path.join(OUT, 'bin', b));
  fs.copyFileSync(path.join(dir, 'LICENSE.txt'), path.join(OUT, 'licencias', 'ffmpeg-LICENSE.txt'));
  fs.rmSync(ex, { recursive: true, force: true });
  console.log('ffmpeg', asset);
  if (fs.existsSync(path.join(SRC, 'ui', 'fonts', 'LICENCIA.txt'))) fs.copyFileSync(path.join(SRC, 'ui', 'fonts', 'LICENCIA.txt'), path.join(OUT, 'licencias', 'fuentes-LICENCIA.txt'));
  const size = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((s, e) => s + (e.isDirectory() ? size(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0);
  console.log('linux-app listo:', Math.round(size(OUT) / 1048576), 'MB, versión', ver);
})().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
