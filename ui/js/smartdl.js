// descargas inteligentes: Petalwave baja solo tus favoritas para escuchar sin internet
// - qué baja, en este orden: tus ♥ que todavía suenan online; las online que escuchás enteras y seguido (tu perfil de
//   gustos, taste.js); y las recomendaciones de "descubrí" que más coinciden con vos. Nunca lo que salteás mucho ni lo
//   que marcaste "no me interesa".
// - cuándo: al abrir y cada 12 horas; en cada vuelta se recalculan las recomendaciones con tus gustos de ese momento.
//   En Android, por defecto solo con WiFi.
// - cuánto: como mucho 10 por vez y hasta el límite que elijas (ajustes → descargas)
// - espacio: siempre deja libre lo que elijas (1 GB por defecto); si no hay, no baja nada y avisa
import { P, api, bus, toast, local } from './core.js';
import { D, T } from './data.js';
import { recsOnline, profile } from './taste.js';

const DONE_KEY = 'pw-smartdl';      // videoIds que ya se bajaron solos (para respetar el límite)
const LAST_KEY = 'pw-smartdl-last';
const EVERY = 12 * 3600e3;
const PER_RUN = 10;
let running = false;

export function netType() {
  const nat = window.PetalwaveNative;
  try { if (nat && nat.net) return nat.net(); } catch {}
  return navigator.onLine === false ? 'sin' : 'wifi';
}
export const smartDone = () => local.get(DONE_KEY, []) || [];

// espacio libre del disco donde se guardan las descargas (se pregunta como mucho cada minuto)
let diskC = { at: 0, v: null };
export async function diskInfo(force) {
  if (!force && Date.now() - diskC.at < 60e3) return diskC.v;
  try { const r = await api.get('/api/disk'); diskC = { at: Date.now(), v: r.free == null ? null : { freeMB: Math.floor(r.free / 1048576), totalMB: Math.floor(r.total / 1048576) } }; }
  catch { diskC = { at: Date.now(), v: null }; }
  return diskC.v;
}
export const minFreeMB = () => Math.max(256, +P.get('minFreeMB') || 1024);
// cuántos MB se pueden usar sin pasar el mínimo (null: no se sabe, se deja seguir)
export async function roomMB() { const d = await diskInfo(); return d ? d.freeMB - minFreeMB() : null; }
let warnedAt = 0;
export function warnSpace() {
  if (Date.now() - warnedAt < 12 * 3600e3) return;
  warnedAt = Date.now();
  const gb = (minFreeMB() / 1024).toLocaleString(undefined, { maximumFractionDigits: 1 });
  toast('poco espacio: las descargas automáticas están en pausa', { sub: `Petalwave deja siempre ${gb} GB libres · ajustes → descargas`, kind: 'warn', ms: 6000 });
}

export async function runSmartDl({ force = false } = {}) {
  if (running || !P.get('smartDl')) return { skipped: 'apagado' };
  if (P.get('offlineMode') === true) return { skipped: 'está activado el modo sin internet' };
  if (!force && Date.now() - (local.get(LAST_KEY, 0) || 0) < EVERY) return { skipped: 'temprano' };
  const net = netType();
  if (net === 'sin') return { skipped: 'sin internet' };
  if (net === 'datos' && P.get('smartDlWifi') !== false) return { skipped: 'solo con WiFi' };
  running = true;
  try {
    local.set(LAST_KEY, Date.now());
    const done = new Set(smartDone());
    const max = +P.get('smartDlMax') || 50;
    let room = Math.min(PER_RUN, max - done.size);
    if (room <= 0) return { skipped: 'límite' };
    const mb = await roomMB();
    if (mb != null) {
      room = Math.min(room, Math.floor(mb / 10));   // ~10 MB por canción en mp3 320
      if (room <= 0) { if (!force) warnSpace(); return { skipped: 'poco espacio' }; }
    }
    const have = new Set(D.tracks.map((t) => t.ytId).filter(Boolean));
    let queued = new Set();
    try { const j = await api.get('/api/downloads'); for (const x of [...(j.active || []), ...(j.history || [])].filter((x) => x.status !== 'error' && x.status !== 'cancelado')) { const m = /[?&]v=([\w-]{11})/.exec(x.url || ''); if (m) queued.add(m[1]); } } catch {}
    // candidatas con puntaje: cuanto más alto, antes se baja
    const prof = profile();
    const own = (vid) => prof.O.get('yt:' + vid) || 0;   // cómo la escuchás vos: entera y seguido (+) o salteada (−)
    const cand = new Map();
    const add = (vid, w) => {
      if (!vid || have.has(vid) || done.has(vid) || queued.has(vid)) return;
      if (prof.nope.has('yt:' + vid) || own(vid) < -0.15) return;   // "no me interesa" o la salteás
      cand.set(vid, Math.max(cand.get(vid) || -Infinity, w + own(vid)));
    };
    // 1) tus me gusta que todavía son online
    const liked = D.playlists.find((p) => p.id === 'liked');
    for (const id of (liked ? liked.tracks : [])) { const t = T(id); if (t && t.remote && t.available !== false) add(t.ytId, 3); }
    // 2) las online que escuchás enteras y seguido (aunque no les diste ♥)
    for (const [k, v] of prof.O) if (k.startsWith('yt:') && v > 0.35) add(k.slice(3), 2);
    // 3) recomendaciones recalculadas ahora con tus gustos (solo las que más coinciden)
    if ([...cand.keys()].length < room) {
      try {
        const r = await recsOnline({ force: true });
        const items = (r.items || []).filter((it) => it.videoId && (it.score == null || it.score >= 0.25)).slice(0, 20);
        items.forEach((it, i) => add(it.videoId, 1 + (it.score || 0) - i * 0.01));
      } catch {}
    }
    const pick = [...cand.entries()].sort((a, b) => b[1] - a[1]).map(([v]) => v).slice(0, room);
    if (!pick.length) return { queued: 0 };
    const d = P.get('dl') || {};
    const format = d.format === 'mp4' || !d.format ? 'mp3' : d.format;
    await api.post('/api/downloads', { urls: pick.map((v) => 'https://music.youtube.com/watch?v=' + v), format, quality: format === 'mp3' ? d.quality || '320' : 'best', cookies: d.cookies || '' });
    for (const v of pick) done.add(v);
    local.set(DONE_KEY, [...done].slice(-2000));
    toast(`bajando ${pick.length} para escuchar sin internet ⇣`, { sub: 'descargas inteligentes · ajustes → descargas', ms: 2600 });
    bus.emit('smartdl', { queued: pick.length });
    return { queued: pick.length };
  } catch (e) { return { error: e.message }; }
  finally { running = false; }
}

export function initSmartDl() {
  setTimeout(() => runSmartDl(), 20e3);          // un rato después de abrir (que cargue todo primero)
  setInterval(() => runSmartDl(), 30 * 60e3);    // revisa cada media hora; baja cada 3 h como mucho
  bus.on('prefs', (k) => { if (k === 'smartDl' && P.get('smartDl')) runSmartDl({ force: true }); });
}
