// 🔔 novedades de tus artistas: cada 12 horas mira en YouTube Music los discos y temas de los artistas que más
// escuchás. La primera vez solo anota lo que ya existe; después, si aparece algo nuevo, avisa y lo muestra en Inicio.
// Pide de a uno y despacio (unos 12 artistas por vuelta), y no hace nada sin internet.
import { P, api, toast, local } from './core.js';
import { remoteTrack } from './data.js';
import { tasteReady } from './taste.js';
import { myTaste, normArtist } from './blend.js';
import { addCard, card, paintCards } from './homecards.js';

const KEY = 'pw-releases', EVERY = 12 * 3600e3, N_ARTISTS = 12;
const state = () => Object.assign({ seen: {}, found: [], at: 0 }, local.get(KEY, {}) || {});
const save = (s) => local.set(KEY, s);
export const newReleases = () => state().found.filter((x) => !x.done);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// de una búsqueda de álbumes, los que son de ese artista
export function ofArtist(items, artist) {
  const want = normArtist(artist);
  return (items || []).filter((it) => it && it.type === 'album' && it.browseId && (it.artists || []).some((a) => normArtist(a) === want));
}
// compara lo que hay ahora con lo que ya se vio: devuelve lo nuevo (la primera vez, nada)
export function diff(s, artist, items, year = new Date().getFullYear()) {
  const k = normArtist(artist), had = s.seen[k], ids = items.map((x) => x.browseId);
  s.seen[k] = [...new Set([...(had || []), ...ids])].slice(-80);
  if (!had) return [];
  // solo de este año o el anterior (YouTube a veces "descubre" discos viejos)
  return items.filter((x) => !had.includes(x.browseId) && (!x.year || +x.year >= year - 1));
}
let busy = false;
export async function checkReleases(force = false) {
  if (busy || P.get('releases') === false || navigator.onLine === false) return;
  const s = state();
  if (!force && Date.now() - s.at < EVERY) return;
  busy = true;
  try {
    const artists = myTaste().a.slice(0, N_ARTISTS);
    if (!artists.length) return;
    const fresh = [];
    for (const a of artists) {
      let items = [];
      try { items = ofArtist((await api.get('/api/ytm/search?filter=albums&q=' + encodeURIComponent(a))).items, a); } catch { continue; }
      for (const x of diff(s, a, items)) fresh.push({ browseId: x.browseId, title: String(x.title || '').slice(0, 120), artist: a, year: x.year || '', thumb: x.thumb || '', at: Date.now() });
      await wait(3000);
    }
    s.at = Date.now();
    s.found = [...fresh, ...s.found].slice(0, 30);
    save(s);
    if (fresh.length) {
      toast(fresh.length > 1 ? `🔔 ${fresh.length} novedades de tus artistas` : `🔔 nuevo de ${fresh[0].artist}: «${fresh[0].title}»`, { ms: 5000, action: { label: 'escuchar', fn: () => playRelease(fresh[0]) } });
      paintCards();
    }
  } finally { busy = false; }
}
export async function playRelease(r) {
  try {
    const a = await api.get('/api/ytm/album/' + encodeURIComponent(r.browseId));
    const ids = (a.tracks || []).filter((x) => x.videoId).map((x) => remoteTrack({ videoId: x.videoId, title: x.title, artists: x.artists, album: a.title, duration: x.duration }).id);
    if (!ids.length) return toast('no pude abrir «' + r.title + '»', { kind: 'warn' });
    markDone(r.browseId);
    (await import('./player.js')).playList(ids, 0);
  } catch (e) { toast('no pude abrir «' + r.title + '»', { sub: e.message, kind: 'warn' }); }
}
function markDone(id) {
  const s = state(); for (const x of s.found) if (!id || x.browseId === id) x.done = true;
  save(s); paintCards();
}
export function initReleases() {
  const go = (n = 0) => { if (tasteReady()) checkReleases(); else if (n < 20) setTimeout(() => go(n + 1), 5000); };
  setTimeout(go, 60e3);   // un minuto después de abrir, para no cargar el arranque
  setInterval(() => checkReleases(), 3600e3);
  addCard('releases', () => {
    const list = newReleases(); if (!list.length || P.get('releases') === false) return null;
    const r = list[0];
    return card({ id: 'releases', cls: 'gift', icon: 'i-sparkle', title: `🔔 nuevo de ${r.artist}: «${r.title}»`, line: list.length > 1 ? `y ${list.length - 1} novedad${list.length > 2 ? 'es' : ''} más de tus artistas` : (r.year ? 'salió en ' + r.year : 'recién salido'),
      actions: [{ label: '▶ escuchar', primary: true, fn: () => playRelease(r) }, { label: list.length > 1 ? 'ya las vi' : 'ya lo vi', fn: () => markDone(list.length > 1 ? '' : r.browseId) }] });
  });
}
