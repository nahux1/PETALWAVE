// TikTok: qué canción suena en cada video que te gustó.
// Los videos salen de TU exportación de datos de TikTok (Ajustes → Cuenta → Descargar tus datos) o de links pegados.
// Para cada video se lee su página (la canción viene en sus datos) o, si no se puede, la información con yt-dlp. No se baja nada.
// Los "sonidos originales" (audio del propio video) no son canciones y se saltean.
// La búsqueda en YouTube Music y la playlist las arma la interfaz, igual en Windows y Android.
'use strict';
const path = require('path');
const { JsonStore, Limiter, run } = require('./util');

const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
// el objeto JSON que empieza en h[i] (llaves balanceadas, respetando los textos)
function jsonAt(h, i) {
  let d = 0, s = false, e = false;
  for (let k = i; k < Math.min(h.length, i + 20000); k++) {
    const c = h[k];
    if (s) { if (e) e = false; else if (c === '\\') e = true; else if (c === '"') s = false; }
    else if (c === '"') s = true;
    else if (c === '{') d++;
    else if (c === '}' && --d === 0) { try { return JSON.parse(h.slice(i, k + 1)); } catch { return null; } }
  }
  return null;
}
const ORIGINAL = /^(original sound|sonido original|som original|son original|suono originale|originalton|оригинальный звук|オリジナル楽曲|原声)/i;
// un video: su número (de cualquier link de TikTok) o un link corto vm./vt.tiktok.com
function videoUrl(x) {
  const s = String(x || '').trim();
  if (/^\d{8,25}$/.test(s)) return { key: s, url: `https://www.tiktok.com/@_/video/${s}` };
  const m = /^https:\/\/(?:vm|vt)\.tiktok\.com\/([\w-]{5,20})\/?$/.exec(s);
  if (m) return { key: 'v' + m[1], url: s };
  return null;
}

class TikTok {
  constructor({ dataDir, ytdlp }) {
    this.ytdlp = ytdlp;
    this.cache = new JsonStore(path.join(dataDir, 'tiktok.json'), () => ({}));
    this.q = new Limiter(2);   // de a dos, para no molestar a TikTok
  }
  // la página del video (versión para celulares) trae la canción en sus datos; si no se puede, yt-dlp
  async fromPage(url) {
    const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'es-AR,es;q=0.9,en;q=0.8' }, signal: AbortSignal.timeout(25000) });
    const h = (await r.text()).slice(0, 3e6);
    const i = h.indexOf('"music":{');
    const mu = i >= 0 ? jsonAt(h, i + 8) : null;
    if (!mu) {
      if (/"statusCode":(10204|10216|10222|10101)/.test(h)) return { gone: true };
      return null;
    }
    const track = String(mu.title || '').trim(), artists = String(mu.authorName || '').split(/,\s*|\s+&\s+/).map((x) => x.trim()).filter(Boolean).slice(0, 6);
    return { track, artists, album: String(mu.album || ''), original: !track || !!mu.original || ORIGINAL.test(track), video: '' };
  }
  async fromYtdlp(url) {
    if (!this.ytdlp) return null;
    const r = await run(this.ytdlp, ['-J', '--skip-download', '--no-warnings', '--no-playlist', '--socket-timeout', '20', '--', url], { timeout: 60000 });
    let j = null;
    try { j = JSON.parse(r.out); } catch {}
    if (!j) return /unavailable|removed|private|not available|10204|10216/i.test(r.err) ? { gone: true } : { error: (r.err.split('\n').find((l) => /ERROR/.test(l)) || 'no se pudo leer').slice(0, 160) };
    const track = String(j.track || '').trim(), artists = (Array.isArray(j.artists) && j.artists.length ? j.artists : j.artist ? [j.artist] : []).map(String).slice(0, 6);
    return { track, artists, album: j.album || '', original: !track || ORIGINAL.test(track) || (artists.length === 1 && artists[0] === j.uploader), video: String(j.title || '').slice(0, 120) };
  }
  async one(x) {
    const v = videoUrl(x);
    if (!v) return { id: String(x), error: 'link no válido' };
    const c = this.cache.data[v.key];
    if (c) return { id: String(x), ...c };
    let out = null;
    try { out = await this.fromPage(v.url); } catch {}
    if (!out) out = await this.fromYtdlp(v.url);
    if (!out) out = { error: 'no se pudo leer la canción del video' };
    if (!out.error) { this.cache.data[v.key] = out; this.cache.save(); }
    return { id: String(x), ...out };
  }
  // el audio del sonido de un video (para reconocer los "sonidos originales" con la huella, como "¿qué suena?").
  // Se lee la página del video, se toma su "playUrl" (solo de los servidores de TikTok) y se devuelven los primeros
  // ~3 MB: alcanza para la huella. Nada se guarda.
  async sound(id) {
    if (!/^\d{8,25}$/.test(String(id))) throw new Error('video no válido');
    const r = await fetch(`https://www.tiktok.com/@_/video/${id}`, { headers: { 'User-Agent': UA, 'Accept-Language': 'es-AR,es;q=0.9,en;q=0.8' }, signal: AbortSignal.timeout(25000) });
    const h = (await r.text()).slice(0, 3e6);
    const i = h.indexOf('"music":{');
    const mu = i >= 0 ? jsonAt(h, i + 8) : null;
    if (!mu || !mu.playUrl) throw new Error(/"statusCode":(10204|10216|10222|10101)/.test(h) ? 'el video ya no existe' : 'el video no trae su sonido');
    const u = new URL(mu.playUrl);
    if (u.protocol !== 'https:' || !/(^|\.)(tiktokcdn\.com|tiktokcdn-us\.com|tiktokcdn-eu\.com|tiktokv\.com|tiktok\.com|muscdn\.com|ibytedtos\.com|byteoversea\.com)$/.test(u.hostname)) throw new Error('sonido en un servidor desconocido');
    const a = await fetch(u, { headers: { 'User-Agent': UA, Referer: 'https://www.tiktok.com/' }, signal: AbortSignal.timeout(30000) });
    if (!a.ok) throw new Error('TikTok no entregó el sonido (' + a.status + ')');
    const chunks = []; let n = 0;
    for await (const c of a.body) { chunks.push(c); n += c.length; if (n > 3e6) break; }
    return { buf: Buffer.concat(chunks).subarray(0, 3e6), musicId: String(mu.id || ''), title: String(mu.title || ''), author: String(mu.authorName || '') };
  }
  music(ids) {
    return Promise.all([].concat(ids || []).slice(0, 12).map((x) => this.q.run(() => this.one(x))));
  }
}

module.exports = { TikTok, videoUrl };
